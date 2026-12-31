#include "ast/internal.hpp"

#include <algorithm>
#include <sstream>
#include <string>
#include <string_view>
#include <vector>

namespace code_engine::detail {
namespace {

struct LineSlice {
    std::uint32_t line_no;
    std::uint32_t start_byte;
    std::uint32_t end_byte;
    std::string_view text;
};

std::vector<LineSlice> split_lines_with_offsets(std::string_view source,
                                                std::uint32_t base_byte,
                                                std::uint32_t base_line) {
    std::vector<LineSlice> lines;
    std::size_t pos = 0;
    std::uint32_t line = base_line;
    while (pos < source.size()) {
        const std::size_t nl = source.find('\n', pos);
        const std::size_t end = (nl == std::string_view::npos) ? source.size() : (nl + 1);
        lines.push_back({line, base_byte + static_cast<std::uint32_t>(pos),
                         base_byte + static_cast<std::uint32_t>(end),
                         source.substr(pos, end - pos)});
        pos = end;
        ++line;
    }
    return lines;
}

std::vector<Chunk> split_oversized_text(std::string_view text, const Symbol* sym,
                                        SourceLocation start_loc,
                                        std::size_t max_chunk_chars,
                                        std::size_t overlap_lines,
                                        std::uint32_t& chunk_counter) {
    std::vector<Chunk> out;
    const auto lines = split_lines_with_offsets(text, start_loc.byte_offset, start_loc.line);
    if (lines.empty()) {
        return out;
    }

    std::size_t idx = 0;
    while (idx < lines.size()) {
        std::size_t end_idx = idx;
        std::size_t accum = 0;
        while (end_idx < lines.size()) {
            const std::size_t next_len = lines[end_idx].text.size();
            if (end_idx > idx && accum + next_len > max_chunk_chars) {
                break;
            }
            accum += next_len;
            ++end_idx;
        }

        const auto& first_line = lines[idx];
        const auto& last_line = lines[end_idx - 1];
        const std::size_t rel_start = first_line.start_byte - start_loc.byte_offset;
        const std::size_t rel_end = last_line.end_byte - start_loc.byte_offset;
        std::string chunk_text(text.substr(rel_start, rel_end - rel_start));
        while (!chunk_text.empty() && (chunk_text.back() == '\n' || chunk_text.back() == '\r')) {
            chunk_text.pop_back();
        }

        if (!chunk_text.empty()) {
            Chunk c;
            c.text = std::move(chunk_text);
            if (sym != nullptr) {
                c.symbol_id = sym->id;
                c.symbol_name = sym->name;
                c.symbol_kind = std::string(to_string(sym->kind));
            }
            c.chunk_index = chunk_counter++;
            c.start = {first_line.line_no, 1, first_line.start_byte};
            c.end = {last_line.line_no, static_cast<std::uint32_t>(last_line.text.size()) + 1,
                     last_line.end_byte};
            out.push_back(std::move(c));
        }

        if (end_idx >= lines.size()) {
            break;
        }
        const std::size_t step_back = std::min(overlap_lines, end_idx - idx - 1);
        idx = end_idx - step_back;
    }
    return out;
}

} // namespace

std::vector<Chunk> build_syntax_chunks(std::string_view source, TSNode root,
                                       const std::vector<Symbol>& symbols,
                                       std::size_t max_chunk_chars,
                                       std::size_t overlap_lines) {
    std::vector<Chunk> chunks;
    if (source.empty()) {
        return chunks;
    }
    const std::size_t effective_max = std::max<std::size_t>(max_chunk_chars, 400);
    std::uint32_t chunk_counter = 0;

    for (const auto& sym : symbols) {
        // Skip namespace/module container symbols if they wrap many inner definitions;
        // their children produce sharper, non-redundant chunks.
        if (sym.kind == SymbolKind::name_space || sym.kind == SymbolKind::module) {
            continue;
        }
        if (sym.end.byte_offset <= sym.start.byte_offset ||
            sym.end.byte_offset > source.size()) {
            continue;
        }

        TSNode node = ts_node_named_descendant_for_byte_range(root, sym.start.byte_offset,
                                                              sym.end.byte_offset);
        const std::uint32_t span_start =
            ts_node_is_null(node) ? sym.start.byte_offset : ts_node_start_byte(node);
        const std::uint32_t span_end =
            ts_node_is_null(node) ? sym.end.byte_offset : ts_node_end_byte(node);
        if (span_end <= span_start || span_end > source.size()) {
            continue;
        }

        std::string_view slice = source.substr(span_start, span_end - span_start);
        if (slice.size() <= effective_max) {
            Chunk c;
            c.text = std::string(slice);
            c.symbol_id = sym.id;
            c.symbol_name = sym.name;
            c.symbol_kind = std::string(to_string(sym.kind));
            c.chunk_index = chunk_counter++;
            c.start = sym.start;
            c.end = sym.end;
            chunks.push_back(std::move(c));
        } else {
            auto parts = split_oversized_text(slice, &sym, sym.start, effective_max,
                                              overlap_lines, chunk_counter);
            for (auto& part : parts) {
                chunks.push_back(std::move(part));
            }
        }
    }

    // Fallback whole-file / module-level chunking when no non-namespace symbols exist
    if (chunks.empty()) {
        bool has_non_ws = false;
        for (char ch : source) {
            if (ch != ' ' && ch != '\t' && ch != '\r' && ch != '\n') {
                has_non_ws = true;
                break;
            }
        }
        if (has_non_ws) {
            auto parts = split_oversized_text(source, nullptr, {1, 1, 0}, effective_max,
                                              overlap_lines, chunk_counter);
            for (auto& part : parts) {
                chunks.push_back(std::move(part));
            }
        }
    }

    return chunks;
}

} // namespace code_engine::detail
