#pragma once

#include <cstdint>
#include <filesystem>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace code_engine {

enum class Language { cpp, c, python, javascript, typescript, tsx, unknown };

enum class SymbolKind {
    function,
    method,
    class_,
    struct_,
    interface_,
    type_,
    name_space,
    module,
    variable,
    unknown
};

struct SourceLocation {
    std::uint32_t line{};
    std::uint32_t column{};
    std::uint32_t byte_offset{};
};

struct Symbol {
    std::string id;
    std::string scope;
    std::string name;
    std::string qualified_name;
    std::string signature;
    SymbolKind kind{SymbolKind::unknown};
    SourceLocation start;
    SourceLocation end;
};

struct Reference {
    std::string text;
    std::string kind;
    std::string target_hint;
    std::string enclosing_symbol_id;
    SourceLocation start;
    SourceLocation end;
};

struct InheritanceRelation {
    std::string child_symbol_id;
    std::string base_name;
    std::string edge_kind; // "inherits" or "implements"
    std::uint32_t line{};
};

struct Chunk {
    std::string text;
    std::string symbol_id;
    std::string symbol_name;
    std::string symbol_kind;
    std::uint32_t chunk_index{};
    SourceLocation start;
    SourceLocation end;
};

struct ParseResult {
    std::string path;
    std::string language;
    bool has_errors{};
    std::uint64_t byte_size{};
    std::uint32_t line_count{};
    std::string content_sha256;
    std::vector<Symbol> symbols;
    std::vector<Reference> references;
    std::vector<InheritanceRelation> inheritance;
    std::vector<Chunk> chunks;
};

struct GraphNode {
    std::string id;
    std::string label;
    std::string kind;
    std::string file;
    std::string language;
    SourceLocation start;
};

struct GraphEdge {
    std::string from;
    std::string to;
    std::string kind;
    std::string status; // "resolved", "ambiguous", "unresolved"
    std::string reference;
    std::uint32_t line{};
};

struct ScanOptions {
    std::vector<std::string> exclusions;
    std::uint64_t max_file_bytes{512 * 1024};
    std::size_t max_files{10000};
    std::size_t max_chunk_chars{2400};
    std::size_t chunk_overlap_lines{4};
};

struct IndexResult {
    std::vector<ParseResult> files;
    std::vector<GraphNode> nodes;
    std::vector<GraphEdge> edges;
    std::unordered_map<std::string, std::vector<std::size_t>> outgoing;
    std::unordered_map<std::string, std::vector<std::size_t>> incoming;
    std::size_t skipped{};
};

[[nodiscard]] ParseResult parse_source(std::string_view source, Language language,
                                       std::string path = "<memory>",
                                       std::size_t max_chunk_chars = 2400,
                                       std::size_t chunk_overlap_lines = 4);

[[nodiscard]] Language detect_language(const std::filesystem::path& path);
[[nodiscard]] std::string_view language_name(Language language) noexcept;

[[nodiscard]] IndexResult index_repository(const std::filesystem::path& root,
                                           const ScanOptions& options);
[[nodiscard]] IndexResult index_repository(const std::filesystem::path& root,
                                           const std::vector<std::string>& exclusions = {});

[[nodiscard]] std::vector<std::string> traverse_dependencies(const IndexResult& index,
                                                             std::string_view start,
                                                             bool reverse = false,
                                                             std::size_t max_depth = 0,
                                                             bool use_dfs = false);

[[nodiscard]] std::string to_json(const ParseResult& result);
[[nodiscard]] std::string to_json(const IndexResult& result);
[[nodiscard]] std::string_view to_string(SymbolKind kind) noexcept;

} // namespace code_engine
