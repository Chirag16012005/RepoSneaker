#pragma once

#include <cstdint>
#include <filesystem>
#include <string>
#include <string_view>
#include <unordered_map>
#include <vector>

namespace code_engine {
enum class Language { cpp };
enum class SymbolKind { function, method, class_, struct_, name_space, unknown };
struct SourceLocation { std::uint32_t line{}; std::uint32_t column{}; std::uint32_t byte_offset{}; };
struct Symbol { std::string id; std::string scope; std::string name; std::string signature; SymbolKind kind{SymbolKind::unknown}; SourceLocation start; SourceLocation end; };
struct Reference { std::string text; std::string kind; SourceLocation start; SourceLocation end; };
struct Chunk { std::string text; SourceLocation start; SourceLocation end; };
struct ParseResult { std::string path; std::string language; bool has_errors{}; std::vector<Symbol> symbols; std::vector<Reference> references; std::vector<Chunk> chunks; };
struct GraphNode { std::string id; std::string label; std::string kind; std::string file; SourceLocation start; };
struct GraphEdge { std::string from; std::string to; std::string kind; std::string status; std::string reference; };
struct IndexResult { std::vector<ParseResult> files; std::vector<GraphNode> nodes; std::vector<GraphEdge> edges; std::unordered_map<std::string, std::vector<std::size_t>> outgoing; std::unordered_map<std::string, std::vector<std::size_t>> incoming; std::size_t skipped{}; };
[[nodiscard]] ParseResult parse_source(std::string_view source, Language language, std::string path = "<memory>");
[[nodiscard]] Language detect_language(const std::filesystem::path& path);
[[nodiscard]] IndexResult index_repository(const std::filesystem::path& root, const std::vector<std::string>& exclusions = {});
[[nodiscard]] std::vector<std::string> traverse_dependencies(const IndexResult& index, std::string_view start, bool reverse = false, std::size_t max_depth = 0);
[[nodiscard]] std::string to_json(const ParseResult& result);
[[nodiscard]] std::string to_json(const IndexResult& result);
[[nodiscard]] std::string_view to_string(SymbolKind kind) noexcept;
} // namespace code_engine
