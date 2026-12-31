#include "code_engine/engine.hpp"
#include "code_engine/analysis.hpp"

#include <sstream>
#include <string>
#include <string_view>

namespace code_engine {
namespace {

constexpr EngineInfo kEngineInfo{
    "RepoSneaker Code Engine",
    "0.1.0",
    0,
    1,
    0,
};

constexpr std::string_view kEngineBanner = "RepoSneaker Code Engine v0.1.0";

void json_string(std::ostringstream& o, std::string_view s) {
    o << '"';
    for (unsigned char c : s) {
        switch (c) {
        case '"':
            o << "\\\"";
            break;
        case '\\':
            o << "\\\\";
            break;
        case '\n':
            o << "\\n";
            break;
        case '\r':
            o << "\\r";
            break;
        case '\t':
            o << "\\t";
            break;
        default:
            if (c < 0x20) {
                o << ' ';
            } else {
                o << static_cast<char>(c);
            }
            break;
        }
    }
    o << '"';
}

void write_loc(std::ostringstream& o, const SourceLocation& p) {
    o << "{\"line\":" << p.line << ",\"column\":" << p.column
      << ",\"byteOffset\":" << p.byte_offset << '}';
}

} // namespace

EngineInfo get_engine_info() noexcept {
    return kEngineInfo;
}

std::string_view get_engine_banner() noexcept {
    return kEngineBanner;
}

std::string_view to_string(SymbolKind kind) noexcept {
    switch (kind) {
    case SymbolKind::function:
        return "function";
    case SymbolKind::method:
        return "method";
    case SymbolKind::class_:
        return "class";
    case SymbolKind::struct_:
        return "struct";
    case SymbolKind::interface_:
        return "interface";
    case SymbolKind::type_:
        return "type";
    case SymbolKind::name_space:
        return "namespace";
    case SymbolKind::module:
        return "module";
    case SymbolKind::variable:
        return "variable";
    default:
        return "unknown";
    }
}

std::string to_json(const ParseResult& r) {
    std::ostringstream o;
    o << "{\"path\":";
    json_string(o, r.path);
    o << ",\"language\":";
    json_string(o, r.language);
    o << ",\"hasErrors\":" << (r.has_errors ? "true" : "false");
    o << ",\"byteSize\":" << r.byte_size;
    o << ",\"lineCount\":" << r.line_count;
    o << ",\"contentSha256\":";
    json_string(o, r.content_sha256);
    o << ",\"symbols\":[";
    for (std::size_t i = 0; i < r.symbols.size(); ++i) {
        if (i) {
            o << ',';
        }
        const auto& s = r.symbols[i];
        o << "{\"id\":";
        json_string(o, s.id);
        o << ",\"scope\":";
        json_string(o, s.scope);
        o << ",\"name\":";
        json_string(o, s.name);
        o << ",\"qualifiedName\":";
        json_string(o, s.qualified_name);
        o << ",\"kind\":";
        json_string(o, to_string(s.kind));
        o << ",\"signature\":";
        json_string(o, s.signature);
        o << ",\"start\":";
        write_loc(o, s.start);
        o << ",\"end\":";
        write_loc(o, s.end);
        o << '}';
    }
    o << "],\"references\":[";
    for (std::size_t i = 0; i < r.references.size(); ++i) {
        if (i) {
            o << ',';
        }
        const auto& x = r.references[i];
        o << "{\"text\":";
        json_string(o, x.text);
        o << ",\"kind\":";
        json_string(o, x.kind);
        o << ",\"targetHint\":";
        json_string(o, x.target_hint);
        o << ",\"enclosingSymbolId\":";
        json_string(o, x.enclosing_symbol_id);
        o << ",\"start\":";
        write_loc(o, x.start);
        o << ",\"end\":";
        write_loc(o, x.end);
        o << '}';
    }
    o << "],\"chunks\":[";
    for (std::size_t i = 0; i < r.chunks.size(); ++i) {
        if (i) {
            o << ',';
        }
        const auto& c = r.chunks[i];
        o << "{\"text\":";
        json_string(o, c.text);
        o << ",\"symbolId\":";
        json_string(o, c.symbol_id);
        o << ",\"symbolName\":";
        json_string(o, c.symbol_name);
        o << ",\"symbolKind\":";
        json_string(o, c.symbol_kind);
        o << ",\"chunkIndex\":" << c.chunk_index;
        o << ",\"start\":";
        write_loc(o, c.start);
        o << ",\"end\":";
        write_loc(o, c.end);
        o << '}';
    }
    o << "]}";
    return o.str();
}

std::string to_json(const IndexResult& r) {
    std::ostringstream o;
    o << "{\"files\":[";
    for (std::size_t i = 0; i < r.files.size(); ++i) {
        if (i) {
            o << ',';
        }
        o << to_json(r.files[i]);
    }
    o << "],\"skipped\":" << r.skipped << ",\"nodes\":[";
    for (std::size_t i = 0; i < r.nodes.size(); ++i) {
        if (i) {
            o << ',';
        }
        const auto& n = r.nodes[i];
        o << "{\"id\":";
        json_string(o, n.id);
        o << ",\"label\":";
        json_string(o, n.label);
        o << ",\"kind\":";
        json_string(o, n.kind);
        o << ",\"file\":";
        json_string(o, n.file);
        o << ",\"language\":";
        json_string(o, n.language);
        o << ",\"start\":";
        write_loc(o, n.start);
        o << '}';
    }
    o << "],\"edges\":[";
    for (std::size_t i = 0; i < r.edges.size(); ++i) {
        if (i) {
            o << ',';
        }
        const auto& e = r.edges[i];
        o << "{\"from\":";
        json_string(o, e.from);
        o << ",\"to\":";
        json_string(o, e.to);
        o << ",\"kind\":";
        json_string(o, e.kind);
        o << ",\"status\":";
        json_string(o, e.status);
        o << ",\"reference\":";
        json_string(o, e.reference);
        o << ",\"line\":" << e.line << '}';
    }
    o << "]}";
    return o.str();
}

} // namespace code_engine
