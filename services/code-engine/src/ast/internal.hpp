#pragma once

#include "code_engine/analysis.hpp"

#include <tree_sitter/api.h>

#include <vector>

namespace code_engine::detail {

std::vector<Chunk> build_syntax_chunks(std::string_view source, TSNode root,
                                       const std::vector<Symbol>& symbols,
                                       std::size_t max_chunk_chars,
                                       std::size_t overlap_lines);

void resolve_and_build_graph(IndexResult& out);

} // namespace code_engine::detail
