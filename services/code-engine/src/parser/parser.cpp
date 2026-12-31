#include "code_engine/analysis.hpp"
#include "ast/internal.hpp"
#include "ast/sha256.hpp"

#include <tree_sitter/api.h>

#include <algorithm>
#include <cctype>
#include <functional>
#include <memory>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

extern "C" {
const TSLanguage* tree_sitter_c();
const TSLanguage* tree_sitter_cpp();
const TSLanguage* tree_sitter_python();
const TSLanguage* tree_sitter_javascript();
const TSLanguage* tree_sitter_typescript();
const TSLanguage* tree_sitter_tsx();
}

namespace code_engine {
namespace {

struct ParserDeleter {
    void operator()(TSParser* p) const noexcept { ts_parser_delete(p); }
};
struct TreeDeleter {
    void operator()(TSTree* t) const noexcept { ts_tree_delete(t); }
};
using ParserPtr = std::unique_ptr<TSParser, ParserDeleter>;
using TreePtr = std::unique_ptr<TSTree, TreeDeleter>;

SourceLocation to_loc(TSPoint p, std::uint32_t byte) noexcept {
    return {p.row + 1, p.column + 1, byte};
}

std::string trim_copy(std::string_view sv) {
    const auto first = sv.find_first_not_of(" \t\r\n");
    if (first == std::string_view::npos) {
        return {};
    }
    const auto last = sv.find_last_not_of(" \t\r\n");
    return std::string(sv.substr(first, last - first + 1));
}

std::string node_text(TSNode n, std::string_view src) {
    if (ts_node_is_null(n)) {
        return {};
    }
    const auto a = ts_node_start_byte(n);
    const auto b = ts_node_end_byte(n);
    if (b < a || b > src.size()) {
        return {};
    }
    return std::string(src.substr(a, b - a));
}

std::string decl_name(TSNode n, std::string_view src) {
    if (ts_node_is_null(n)) {
        return {};
    }
    const std::string_view type = ts_node_type(n);
    if (type.find("identifier") != std::string_view::npos || type == "operator_name" ||
        type == "property_identifier") {
        return node_text(n, src);
    }
    for (std::uint32_t i = 0; i < ts_node_child_count(n); ++i) {
        auto name = decl_name(ts_node_child(n, i), src);
        if (!name.empty()) {
            return name;
        }
    }
    return {};
}

const TSLanguage* ts_language_for(Language lang) noexcept {
    switch (lang) {
    case Language::c:
        return tree_sitter_c();
    case Language::cpp:
        return tree_sitter_cpp();
    case Language::python:
        return tree_sitter_python();
    case Language::javascript:
        return tree_sitter_javascript();
    case Language::typescript:
        return tree_sitter_typescript();
    case Language::tsx:
        return tree_sitter_tsx();
    default:
        return nullptr;
    }
}

std::uint32_t count_lines(std::string_view src) noexcept {
    if (src.empty()) {
        return 0;
    }
    std::uint32_t lines = 1;
    for (char ch : src) {
        if (ch == '\n') {
            ++lines;
        }
    }
    return lines;
}

std::string build_signature(std::string_view raw, Language lang) {
    std::string sig = trim_copy(raw);
    if (lang == Language::python) {
        const auto colon = sig.find(':');
        if (colon != std::string::npos) {
            sig = trim_copy(std::string_view(sig).substr(0, colon));
        }
    } else {
        const auto brace = sig.find('{');
        if (brace != std::string::npos) {
            sig = trim_copy(std::string_view(sig).substr(0, brace));
        }
    }
    for (char& ch : sig) {
        if (ch == '\n' || ch == '\r' || ch == '\t') {
            ch = ' ';
        }
    }
    if (sig.size() > 220) {
        sig.resize(220);
    }
    return sig;
}

void collect_base_identifiers(TSNode n, std::string_view src, const std::string& child_id,
                              const std::string& edge_kind,
                              std::vector<InheritanceRelation>& out) {
    if (ts_node_is_null(n)) {
        return;
    }
    const std::string_view t = ts_node_type(n);
    if (t == "type_identifier" || t == "identifier" || t == "qualified_identifier" ||
        t == "scoped_type_identifier" || t == "attribute") {
        auto text = trim_copy(node_text(n, src));
        if (!text.empty() && text != "public" && text != "private" && text != "protected" &&
            text != "virtual" && text != "extends" && text != "implements") {
            out.push_back(
                {child_id, std::move(text), edge_kind, ts_node_start_point(n).row + 1});
            return;
        }
    }
    for (std::uint32_t i = 0; i < ts_node_child_count(n); ++i) {
        collect_base_identifiers(ts_node_child(n, i), src, child_id, edge_kind, out);
    }
}

std::string strip_quotes(std::string s) {
    s = trim_copy(s);
    if (s.size() >= 2 && ((s.front() == '"' && s.back() == '"') ||
                          (s.front() == '\'' && s.back() == '\'') ||
                          (s.front() == '<' && s.back() == '>'))) {
        return s.substr(1, s.size() - 2);
    }
    return s;
}

} // namespace

std::string_view language_name(Language language) noexcept {
    switch (language) {
    case Language::cpp:
        return "cpp";
    case Language::c:
        return "c";
    case Language::python:
        return "python";
    case Language::javascript:
        return "javascript";
    case Language::typescript:
        return "typescript";
    case Language::tsx:
        return "tsx";
    default:
        return "unknown";
    }
}

Language detect_language(const std::filesystem::path& path) {
    auto ext = path.extension().string();
    std::transform(ext.begin(), ext.end(), ext.begin(),
                   [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    if (ext == ".c") {
        return Language::c;
    }
    if (ext == ".cpp" || ext == ".cc" || ext == ".cxx" || ext == ".hpp" || ext == ".hh" ||
        ext == ".hxx" || ext == ".h") {
        return Language::cpp;
    }
    if (ext == ".py" || ext == ".pyi") {
        return Language::python;
    }
    if (ext == ".js" || ext == ".jsx" || ext == ".mjs" || ext == ".cjs") {
        return Language::javascript;
    }
    if (ext == ".ts" || ext == ".mts" || ext == ".cts") {
        return Language::typescript;
    }
    if (ext == ".tsx") {
        return Language::tsx;
    }
    throw std::invalid_argument("unsupported language extension: " + ext);
}

ParseResult parse_source(std::string_view source, Language language, std::string path,
                         std::size_t max_chunk_chars, std::size_t chunk_overlap_lines) {
    ParseResult out;
    out.path = std::move(path);
    out.language = std::string(language_name(language));
    out.byte_size = source.size();
    out.line_count = count_lines(source);
    out.content_sha256 = detail::sha256_hex(source);

    const TSLanguage* ts_lang = ts_language_for(language);
    if (ts_lang == nullptr) {
        out.has_errors = true;
        return out;
    }

    ParserPtr parser(ts_parser_new());
    if (!parser || !ts_parser_set_language(parser.get(), ts_lang)) {
        out.has_errors = true;
        return out;
    }

    TreePtr tree(ts_parser_parse_string(parser.get(), nullptr, source.data(),
                                        static_cast<std::uint32_t>(source.size())));
    if (!tree) {
        out.has_errors = true;
        return out;
    }

    TSNode root = ts_tree_root_node(tree.get());
    out.has_errors = ts_node_has_error(root);

    struct ScopeFrame {
        std::string kind;
        std::string name;
        std::string symbol_id;
    };
    std::vector<ScopeFrame> scopes;

    auto current_enclosing_id = [&]() -> std::string {
        for (auto it = scopes.rbegin(); it != scopes.rend(); ++it) {
            if (!it->symbol_id.empty()) {
                return it->symbol_id;
            }
        }
        return {};
    };

    auto make_scope_string = [&]() -> std::string {
        std::string s;
        for (const auto& frame : scopes) {
            if (!s.empty()) {
                s += "::";
            }
            s += frame.name;
        }
        return s;
    };

    auto in_class_scope = [&]() -> bool {
        for (const auto& frame : scopes) {
            if (frame.kind == "class" || frame.kind == "struct" || frame.kind == "interface") {
                return true;
            }
        }
        return false;
    };

    std::function<void(TSNode)> walk = [&](TSNode n) {
        const std::string_view type = ts_node_type(n);
        bool pushed_scope = false;

        SymbolKind detected_kind = SymbolKind::unknown;
        bool is_scope = false;
        bool is_callable = false;
        std::string sym_name;

        if (language == Language::c || language == Language::cpp) {
            if (type == "namespace_definition") {
                detected_kind = SymbolKind::name_space;
                is_scope = true;
            } else if (type == "class_specifier") {
                detected_kind = SymbolKind::class_;
                is_scope = true;
            } else if (type == "struct_specifier") {
                detected_kind = SymbolKind::struct_;
                is_scope = true;
            } else if (type == "function_definition") {
                detected_kind = in_class_scope() ? SymbolKind::method : SymbolKind::function;
                is_callable = true;
            }
            if (is_scope || is_callable) {
                TSNode name_node = ts_node_child_by_field_name(n, "name", 4);
                if (ts_node_is_null(name_node) && is_callable) {
                    name_node = ts_node_child_by_field_name(n, "declarator", 10);
                }
                if (!ts_node_is_null(name_node)) {
                    sym_name = is_callable ? decl_name(name_node, source)
                                           : trim_copy(node_text(name_node, source));
                }
            }
        } else if (language == Language::python) {
            if (type == "class_definition") {
                detected_kind = SymbolKind::class_;
                is_scope = true;
            } else if (type == "function_definition") {
                detected_kind = in_class_scope() ? SymbolKind::method : SymbolKind::function;
                is_callable = true;
            }
            if (is_scope || is_callable) {
                TSNode name_node = ts_node_child_by_field_name(n, "name", 4);
                sym_name = trim_copy(node_text(name_node, source));
            }
        } else {
            // JavaScript / TypeScript / TSX
            if (type == "class_declaration" || type == "abstract_class_declaration") {
                detected_kind = SymbolKind::class_;
                is_scope = true;
                sym_name = trim_copy(node_text(ts_node_child_by_field_name(n, "name", 4), source));
            } else if (type == "interface_declaration") {
                detected_kind = SymbolKind::interface_;
                is_scope = true;
                sym_name = trim_copy(node_text(ts_node_child_by_field_name(n, "name", 4), source));
            } else if (type == "type_alias_declaration" || type == "enum_declaration") {
                detected_kind = SymbolKind::type_;
                sym_name = trim_copy(node_text(ts_node_child_by_field_name(n, "name", 4), source));
            } else if (type == "module" || type == "internal_module") {
                detected_kind = SymbolKind::name_space;
                is_scope = true;
                sym_name = trim_copy(node_text(ts_node_child_by_field_name(n, "name", 4), source));
            } else if (type == "function_declaration" || type == "generator_function_declaration") {
                detected_kind = SymbolKind::function;
                is_callable = true;
                sym_name = trim_copy(node_text(ts_node_child_by_field_name(n, "name", 4), source));
            } else if (type == "method_definition") {
                detected_kind = SymbolKind::method;
                is_callable = true;
                sym_name = trim_copy(node_text(ts_node_child_by_field_name(n, "name", 4), source));
            } else if (type == "variable_declarator") {
                TSNode value = ts_node_child_by_field_name(n, "value", 5);
                if (!ts_node_is_null(value)) {
                    const std::string_view vtype = ts_node_type(value);
                    if (vtype == "arrow_function" || vtype == "function_expression" ||
                        vtype == "function") {
                        detected_kind = SymbolKind::function;
                        is_callable = true;
                        sym_name = trim_copy(
                            node_text(ts_node_child_by_field_name(n, "name", 4), source));
                    }
                }
            }
        }

        std::string created_symbol_id;
        if (detected_kind != SymbolKind::unknown && !sym_name.empty()) {
            Symbol s;
            s.name = sym_name;
            s.scope = make_scope_string();
            s.qualified_name = s.scope.empty() ? s.name : (s.scope + "::" + s.name);
            s.kind = detected_kind;
            s.start = to_loc(ts_node_start_point(n), ts_node_start_byte(n));
            s.end = to_loc(ts_node_end_point(n), ts_node_end_byte(n));
            s.signature = build_signature(node_text(n, source), language);
            s.id = s.qualified_name + "@" + std::to_string(s.start.line) + ":" +
                   std::to_string(s.start.byte_offset);
            created_symbol_id = s.id;

            // Inheritance / interface implementation extraction
            if (language == Language::cpp &&
                (detected_kind == SymbolKind::class_ || detected_kind == SymbolKind::struct_)) {
                for (std::uint32_t i = 0; i < ts_node_child_count(n); ++i) {
                    TSNode child = ts_node_child(n, i);
                    if (std::string_view(ts_node_type(child)) == "base_class_clause") {
                        collect_base_identifiers(child, source, s.id, "inherits",
                                                 out.inheritance);
                    }
                }
            } else if (language == Language::python && detected_kind == SymbolKind::class_) {
                TSNode bases = ts_node_child_by_field_name(n, "superclasses", 12);
                if (!ts_node_is_null(bases)) {
                    collect_base_identifiers(bases, source, s.id, "inherits", out.inheritance);
                }
            } else if ((language == Language::javascript || language == Language::typescript ||
                        language == Language::tsx) &&
                       detected_kind == SymbolKind::class_) {
                for (std::uint32_t i = 0; i < ts_node_child_count(n); ++i) {
                    TSNode child = ts_node_child(n, i);
                    const std::string_view ct = ts_node_type(child);
                    if (ct == "class_heritage") {
                        for (std::uint32_t j = 0; j < ts_node_child_count(child); ++j) {
                            TSNode clause = ts_node_child(child, j);
                            const std::string_view clause_t = ts_node_type(clause);
                            if (clause_t == "extends_clause") {
                                collect_base_identifiers(clause, source, s.id, "inherits",
                                                         out.inheritance);
                            } else if (clause_t == "implements_clause") {
                                collect_base_identifiers(clause, source, s.id, "implements",
                                                         out.inheritance);
                            } else {
                                collect_base_identifiers(clause, source, s.id, "inherits",
                                                         out.inheritance);
                            }
                        }
                    }
                }
            }

            out.symbols.push_back(std::move(s));

            if (is_scope || is_callable) {
                scopes.push_back(
                    {std::string(to_string(detected_kind)), sym_name, created_symbol_id});
                pushed_scope = true;
            }
        }

        // References: includes, imports, calls, instantiations
        const std::string enclosing = current_enclosing_id();
        if (type == "preproc_include") {
            TSNode p = ts_node_child_by_field_name(n, "path", 4);
            const std::string raw = ts_node_is_null(p) ? node_text(n, source) : node_text(p, source);
            out.references.push_back({raw, "include", strip_quotes(raw), enclosing,
                                      to_loc(ts_node_start_point(n), ts_node_start_byte(n)),
                                      to_loc(ts_node_end_point(n), ts_node_end_byte(n))});
        } else if (type == "using_declaration" || type == "namespace_alias") {
            out.references.push_back({trim_copy(node_text(n, source)), "import", {}, enclosing,
                                      to_loc(ts_node_start_point(n), ts_node_start_byte(n)),
                                      to_loc(ts_node_end_point(n), ts_node_end_byte(n))});
        } else if (language == Language::python &&
                   (type == "import_statement" || type == "import_from_statement")) {
            std::string hint;
            if (type == "import_from_statement") {
                TSNode mod = ts_node_child_by_field_name(n, "module_name", 11);
                hint = trim_copy(node_text(mod, source));
            } else {
                TSNode mod = ts_node_child_by_field_name(n, "name", 4);
                hint = trim_copy(node_text(mod, source));
            }
            out.references.push_back({trim_copy(node_text(n, source)), "import", hint, enclosing,
                                      to_loc(ts_node_start_point(n), ts_node_start_byte(n)),
                                      to_loc(ts_node_end_point(n), ts_node_end_byte(n))});
        } else if ((language == Language::javascript || language == Language::typescript ||
                    language == Language::tsx) &&
                   type == "import_statement") {
            TSNode src_node = ts_node_child_by_field_name(n, "source", 6);
            const std::string hint = strip_quotes(node_text(src_node, source));
            out.references.push_back({trim_copy(node_text(n, source)), "import", hint, enclosing,
                                      to_loc(ts_node_start_point(n), ts_node_start_byte(n)),
                                      to_loc(ts_node_end_point(n), ts_node_end_byte(n))});
        } else if (type == "call_expression" || type == "call") {
            TSNode fn_node = ts_node_child_by_field_name(n, "function", 8);
            if (!ts_node_is_null(fn_node)) {
                auto fn_text = trim_copy(node_text(fn_node, source));
                if (!fn_text.empty()) {
                    out.references.push_back(
                        {std::move(fn_text), "call", {}, enclosing,
                         to_loc(ts_node_start_point(fn_node), ts_node_start_byte(fn_node)),
                         to_loc(ts_node_end_point(fn_node), ts_node_end_byte(fn_node))});
                }
            }
        } else if (type == "new_expression") {
            TSNode ctor = ts_node_child_by_field_name(n, "constructor", 11);
            if (!ts_node_is_null(ctor)) {
                auto ctor_text = trim_copy(node_text(ctor, source));
                if (!ctor_text.empty()) {
                    out.references.push_back(
                        {std::move(ctor_text), "call", {}, enclosing,
                         to_loc(ts_node_start_point(ctor), ts_node_start_byte(ctor)),
                         to_loc(ts_node_end_point(ctor), ts_node_end_byte(ctor))});
                }
            }
        }

        for (std::uint32_t i = 0; i < ts_node_child_count(n); ++i) {
            walk(ts_node_child(n, i));
        }

        if (pushed_scope) {
            scopes.pop_back();
        }
    };

    walk(root);
    out.chunks = detail::build_syntax_chunks(source, root, out.symbols, max_chunk_chars,
                                             chunk_overlap_lines);
    return out;
}

} // namespace code_engine
