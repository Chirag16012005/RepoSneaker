#include "code_engine/engine.hpp"
#include "code_engine/analysis.hpp"

#include <tree_sitter/api.h>
extern "C" const TSLanguage* tree_sitter_cpp();

#include <algorithm>
#include <cctype>
#include <fstream>
#include <memory>
#include <stdexcept>
#include <functional>
#include <sstream>
#include <unordered_map>
#include <unordered_set>

namespace code_engine {
namespace {
constexpr EngineInfo kEngineInfo{"RepoSneaker Code Engine", "0.1.0", 0, 1, 0};
constexpr std::string_view kEngineBanner = "RepoSneaker Code Engine v0.1.0";
}
EngineInfo get_engine_info() noexcept { return kEngineInfo; }
std::string_view get_engine_banner() noexcept { return kEngineBanner; }
namespace {
struct ParserDeleter { void operator()(TSParser* p) const { ts_parser_delete(p); } };
struct TreeDeleter { void operator()(TSTree* t) const { ts_tree_delete(t); } };
using Parser = std::unique_ptr<TSParser, ParserDeleter>;
using Tree = std::unique_ptr<TSTree, TreeDeleter>;
SourceLocation loc(TSPoint p, std::uint32_t byte) { return {p.row + 1, p.column + 1, byte}; }
std::string trim(std::string s) {
    const auto first = s.find_first_not_of(" \t\r\n");
    if (first == std::string::npos) return {};
    return s.substr(first, s.find_last_not_of(" \t\r\n") - first + 1);
}
std::string node_text(TSNode n, std::string_view src) {
    auto a = ts_node_start_byte(n), b = ts_node_end_byte(n);
    if (b < a || b > src.size()) return {};
    return std::string(src.substr(a, b - a));
}
std::string decl_name(TSNode n, std::string_view src) {
    if (ts_node_is_null(n)) return {};
    const char* type = ts_node_type(n);
    if (std::string_view(type).find("identifier") != std::string_view::npos || std::string_view(type) == "operator_name") return node_text(n, src);
    for (std::uint32_t i = 0; i < ts_node_child_count(n); ++i) {
        auto name = decl_name(ts_node_child(n, i), src);
        if (!name.empty()) return name;
    }
    return {};
}
void json_string(std::ostringstream& o, std::string_view s) {
    o << '"';
    for (unsigned char c : s) {
        switch (c) { case '"': o << "\\\""; break; case '\\': o << "\\\\"; break; case '\n': o << "\\n"; break; case '\r': o << "\\r"; break; case '\t': o << "\\t"; break; default: if (c < 0x20) o << ' '; else o << static_cast<char>(c); }
    }
    o << '"';
}
void write_loc(std::ostringstream& o, const SourceLocation& p) { o << "{\"line\":" << p.line << ",\"column\":" << p.column << ",\"byteOffset\":" << p.byte_offset << '}'; }
std::string base_name(std::string s) {
    s = trim(s); while (!s.empty() && (s.back() == ';' || s.back() == ')' || s.back() == '(')) s.pop_back();
    if (s.starts_with("using namespace ")) s.erase(0, 16); else if (s.starts_with("using ")) s.erase(0, 6);
    auto p = s.rfind("::"); if (p != std::string::npos) s.erase(0, p + 2);
    p = s.rfind('.'); if (p != std::string::npos) s.erase(0, p + 1);
    p = s.rfind("->"); if (p != std::string::npos) s.erase(0, p + 2);
    return s;
}
bool excluded_path(const std::filesystem::path& rel, const std::vector<std::string>& excludes, const std::vector<std::string>& gitignore) {
    auto s = rel.generic_string();
    static const std::unordered_set<std::string> dirs{".git", "node_modules", "build", "dist", "out", "target", "vendor", "third_party", ".vs"};
    for (const auto& part : rel) if (dirs.contains(part.string())) return true;
    for (const auto& pat : excludes) if (!pat.empty() && (s.find(pat) != std::string::npos || rel.filename() == pat)) return true;
    for (auto pat : gitignore) {
        pat = trim(pat); if (pat.empty() || pat[0] == '#') continue;
        if (pat[0] == '!') continue;
        if (pat.back() == '/') pat.pop_back();
        if (pat.find('/') == std::string::npos) { if (s.find(pat) != std::string::npos) return true; }
        else if (s.rfind(pat, 0) == 0) return true;
    }
    return false;
}
}

ParseResult parse_source(std::string_view source, Language language, std::string path) {
    ParseResult out; out.path = std::move(path); out.language = language == Language::cpp ? "cpp" : "unknown";
    Parser parser(ts_parser_new());
    if (!parser || !ts_parser_set_language(parser.get(), tree_sitter_cpp())) { out.has_errors = true; return out; }
    Tree tree(ts_parser_parse_string(parser.get(), nullptr, source.data(), static_cast<std::uint32_t>(source.size())));
    if (!tree) { out.has_errors = true; return out; }
    TSNode root = ts_tree_root_node(tree.get()); out.has_errors = ts_node_has_error(root);
    std::vector<std::string> scopes;
    std::function<void(TSNode)> walk = [&](TSNode n) {
        const std::string type = ts_node_type(n);
        const bool scope_node = type == "namespace_definition" || type == "class_specifier" || type == "struct_specifier";
        const bool function = type == "function_definition";
        std::string name;
        TSNode name_node = ts_node_child_by_field_name(n, "name", 4);
        if (ts_node_is_null(name_node) && function) name_node = ts_node_child_by_field_name(n, "declarator", 10);
        if (!ts_node_is_null(name_node)) name = function ? decl_name(name_node, source) : node_text(name_node, source);
        if ((scope_node || function) && !name.empty()) {
            Symbol s; s.name = name; s.scope.clear(); for (const auto& scope : scopes) { if (!s.scope.empty()) s.scope += "::"; s.scope += scope.substr(scope.find(' ') + 1); } s.kind = type == "namespace_definition" ? SymbolKind::name_space : type == "class_specifier" ? SymbolKind::class_ : type == "struct_specifier" ? SymbolKind::struct_ : (std::find_if(scopes.begin(), scopes.end(), [](const auto& x){ return x.starts_with("class ") || x.starts_with("struct "); }) != scopes.end() ? SymbolKind::method : SymbolKind::function);
            s.start = loc(ts_node_start_point(n), ts_node_start_byte(n)); s.end = loc(ts_node_end_point(n), ts_node_end_byte(n));
            s.signature = trim(node_text(n, source)); auto brace = s.signature.find('{'); if (brace != std::string::npos) s.signature = trim(s.signature.substr(0, brace));
            s.id = s.scope + (s.scope.empty() ? "" : "::") + s.name + "@" + std::to_string(s.start.line) + ":" + std::to_string(s.start.byte_offset);
            out.symbols.push_back(std::move(s));
            if (scope_node) scopes.push_back((type == "class_specifier" ? "class " : type == "struct_specifier" ? "struct " : "namespace ") + name);
        }
        if (type == "preproc_include") {
            auto p = ts_node_child_by_field_name(n, "path", 4); auto text = ts_node_is_null(p) ? node_text(n, source) : node_text(p, source);
            out.references.push_back({text, "include", loc(ts_node_start_point(n), ts_node_start_byte(n)), loc(ts_node_end_point(n), ts_node_end_byte(n))});
        } else if (type == "call_expression") {
            auto f = ts_node_child_by_field_name(n, "function", 8); if (!ts_node_is_null(f)) out.references.push_back({node_text(f, source), "call", loc(ts_node_start_point(f), ts_node_start_byte(f)), loc(ts_node_end_point(f), ts_node_end_byte(f))});
        } else if (type == "using_declaration" || type == "namespace_alias") {
            out.references.push_back({node_text(n, source), "import", loc(ts_node_start_point(n), ts_node_start_byte(n)), loc(ts_node_end_point(n), ts_node_end_byte(n))});
        }
        for (std::uint32_t i = 0; i < ts_node_child_count(n); ++i) walk(ts_node_child(n, i));
        if (scope_node && !name.empty()) scopes.pop_back();
    };
    walk(root);
    for (const auto& s : out.symbols) out.chunks.push_back({trim(node_text(ts_node_named_descendant_for_byte_range(root, s.start.byte_offset, s.end.byte_offset), source)), s.start, s.end});
    if (out.chunks.empty() && !trim(std::string(source)).empty()) out.chunks.push_back({std::string(source), {1,1,0}, loc(ts_node_end_point(root), static_cast<std::uint32_t>(source.size()))});
    return out;
}

Language detect_language(const std::filesystem::path& p) { auto e = p.extension().string(); std::transform(e.begin(), e.end(), e.begin(), [](unsigned char c){ return static_cast<char>(std::tolower(c)); }); if (e == ".cpp" || e == ".cc" || e == ".cxx" || e == ".hpp" || e == ".hh" || e == ".hxx" || e == ".h") return Language::cpp; throw std::invalid_argument("unsupported language: " + e); }

IndexResult index_repository(const std::filesystem::path& root, const std::vector<std::string>& exclusions) {
    IndexResult out; std::vector<std::string> ignores; std::ifstream gi(root / ".gitignore"); std::string line; while (std::getline(gi, line)) ignores.push_back(line);
    std::error_code ec; auto base = std::filesystem::weakly_canonical(root, ec); if (ec || !std::filesystem::is_directory(base)) throw std::runtime_error("repository path is not a directory");
    for (std::filesystem::recursive_directory_iterator it(base, std::filesystem::directory_options::skip_permission_denied, ec), end; it != end; it.increment(ec)) {
        if (ec) { ec.clear(); continue; }
        auto rel = std::filesystem::relative(it->path(), base, ec); if (ec) { ec.clear(); continue; }
        if (excluded_path(rel, exclusions, ignores)) { if (it->is_directory()) it.disable_recursion_pending(); continue; }
        if (!it->is_regular_file()) continue;
        try { (void)detect_language(it->path()); } catch (...) { ++out.skipped; continue; }
        std::ifstream f(it->path(), std::ios::binary); if (!f) { ++out.skipped; continue; }
        std::string src((std::istreambuf_iterator<char>(f)), {}); if (src.find('\0') != std::string::npos) { ++out.skipped; continue; }
        out.files.push_back(parse_source(src, Language::cpp, rel.generic_string()));
    }
    std::unordered_map<std::string, std::vector<std::size_t>> names; std::unordered_map<std::string, std::size_t> file_nodes;
    for (std::size_t i=0;i<out.files.size();++i) { const auto& f=out.files[i]; GraphNode fn{"file:"+f.path, f.path, "file", f.path, {}}; file_nodes[f.path]=out.nodes.size(); out.nodes.push_back(fn); for (const auto& s:f.symbols) { auto id="symbol:"+f.path+":"+s.id; names[s.name].push_back(out.nodes.size()); out.nodes.push_back({id,s.name,std::string(to_string(s.kind)),f.path,s.start}); out.edges.push_back({fn.id,id,"defines","resolved",s.name}); } }
    for (const auto& f:out.files) for (const auto& r:f.references) {
        if (r.kind == "include") { std::string wanted=r.text; if (wanted.size()>1 && (wanted.front()=='<' || wanted.front()=='"')) wanted=wanted.substr(1,wanted.size()-2); std::vector<std::string> targets; auto parent=std::filesystem::path(f.path).parent_path(); for (const auto& other:out.files) { auto candidate=std::filesystem::path(other.path); if (candidate.filename()==wanted || candidate==parent/wanted) targets.push_back(other.path); }
            if (targets.size()==1) out.edges.push_back({out.nodes[file_nodes[f.path]].id,out.nodes[file_nodes[targets[0]]].id,"include","resolved",r.text}); else out.edges.push_back({out.nodes[file_nodes[f.path]].id,targets.empty()?"unresolved:file:"+wanted:"ambiguous:file:"+wanted,"include",targets.empty()?"unresolved":"ambiguous",r.text}); continue; }
        auto key=base_name(r.text); auto found=names.find(key); std::string from=out.nodes[file_nodes[f.path]].id; for (const auto& sym:f.symbols) if ((sym.kind==SymbolKind::function || sym.kind==SymbolKind::method) && sym.start.byte_offset<=r.start.byte_offset && sym.end.byte_offset>=r.start.byte_offset) from="symbol:"+f.path+":"+sym.id;
        if (found==names.end()) out.edges.push_back({from,"unresolved:symbol:"+key,r.kind,"unresolved",r.text}); else if (found->second.size()==1) { const auto& target=out.nodes[found->second[0]]; out.edges.push_back({from,target.id,r.kind,"resolved",r.text}); if(target.file!=f.path) out.edges.push_back({out.nodes[file_nodes[f.path]].id,out.nodes[file_nodes[target.file]].id,"call_dependency","resolved",r.text}); } else out.edges.push_back({from,"ambiguous:symbol:"+key,r.kind,"ambiguous",r.text});
    }
    for (std::size_t i=0;i<out.edges.size();++i) { const auto& e=out.edges[i]; if (e.status=="resolved") { out.outgoing[e.from].push_back(i); out.incoming[e.to].push_back(i); } }
    return out;
}

std::vector<std::string> traverse_dependencies(const IndexResult& idx, std::string_view start, bool reverse, std::size_t max_depth) {
    std::unordered_set<std::string> seen{std::string(start)}; std::vector<std::string> q{std::string(start)}, result; std::unordered_map<std::string,std::size_t> depth{{std::string(start),0}};
    for (std::size_t i=0;i<q.size();++i) { const auto cur=q[i]; if (max_depth && depth[cur]>=max_depth) continue; const auto& adjacency=reverse?idx.incoming:idx.outgoing; auto it=adjacency.find(cur); if(it==adjacency.end()) continue; for (auto edge_index:it->second) { const auto& e=idx.edges[edge_index]; if (e.kind=="defines") continue; const auto& next=reverse?e.from:e.to; if (seen.insert(next).second) { depth[next]=depth[cur]+1; result.push_back(next); q.push_back(next); } } }
    return result;
}
std::string_view to_string(SymbolKind k) noexcept { switch(k){case SymbolKind::function:return "function";case SymbolKind::method:return "method";case SymbolKind::class_:return "class";case SymbolKind::struct_:return "struct";case SymbolKind::name_space:return "namespace";default:return "unknown";} }
std::string to_json(const ParseResult& r) {
    std::ostringstream o; o << "{\"path\":"; json_string(o,r.path); o << ",\"language\":"; json_string(o,r.language); o << ",\"hasErrors\":" << (r.has_errors?"true":"false") << ",\"symbols\":[";
    for (std::size_t i=0;i<r.symbols.size();++i) { if(i)o<<','; const auto& s=r.symbols[i]; o<<"{\"id\":";json_string(o,s.id);o<<",\"scope\":";json_string(o,s.scope);o<<",\"name\":";json_string(o,s.name);o<<",\"kind\":";json_string(o,to_string(s.kind));o<<",\"signature\":";json_string(o,s.signature);o<<",\"start\":";write_loc(o,s.start);o<<",\"end\":";write_loc(o,s.end);o<<'}'; }
    o << "],\"references\":[";
    for (std::size_t i=0;i<r.references.size();++i) { if(i)o<<',';const auto& x=r.references[i];o<<"{\"text\":";json_string(o,x.text);o<<",\"kind\":";json_string(o,x.kind);o<<",\"start\":";write_loc(o,x.start);o<<",\"end\":";write_loc(o,x.end);o<<'}'; }
    o << "],\"chunks\":[";
    for (std::size_t i=0;i<r.chunks.size();++i) { if(i)o<<',';const auto& c=r.chunks[i];o<<"{\"text\":";json_string(o,c.text);o<<",\"start\":";write_loc(o,c.start);o<<",\"end\":";write_loc(o,c.end);o<<'}'; }
    return o.str()+"]}";
}
std::string to_json(const IndexResult& r) {
    std::ostringstream o; o << "{\"files\":["; for(std::size_t i=0;i<r.files.size();++i){if(i)o<<',';o<<to_json(r.files[i]);} o << "],\"skipped\":" << r.skipped << ",\"nodes\":[";
    for(std::size_t i=0;i<r.nodes.size();++i){if(i)o<<',';const auto& n=r.nodes[i];o<<"{\"id\":";json_string(o,n.id);o<<",\"label\":";json_string(o,n.label);o<<",\"kind\":";json_string(o,n.kind);o<<",\"file\":";json_string(o,n.file);o<<",\"start\":";write_loc(o,n.start);o<<'}';}
    o << "],\"edges\":["; for(std::size_t i=0;i<r.edges.size();++i){if(i)o<<',';const auto& e=r.edges[i];o<<"{\"from\":";json_string(o,e.from);o<<",\"to\":";json_string(o,e.to);o<<",\"kind\":";json_string(o,e.kind);o<<",\"status\":";json_string(o,e.status);o<<",\"reference\":";json_string(o,e.reference);o<<'}';}
    return o.str()+"]}";
}
} // namespace code_engine
