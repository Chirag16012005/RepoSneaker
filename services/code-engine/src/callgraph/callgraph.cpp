#include "code_engine/analysis.hpp"
#include "ast/internal.hpp"

#include <algorithm>
#include <filesystem>
#include <queue>
#include <string>
#include <string_view>
#include <unordered_map>
#include <unordered_set>
#include <vector>

namespace code_engine::detail {
namespace {

std::string trim_copy(std::string_view sv) {
    const auto first = sv.find_first_not_of(" \t\r\n");
    if (first == std::string_view::npos) {
        return {};
    }
    const auto last = sv.find_last_not_of(" \t\r\n");
    return std::string(sv.substr(first, last - first + 1));
}

std::string base_symbol_name(std::string s) {
    s = trim_copy(s);
    while (!s.empty() && (s.back() == ';' || s.back() == ')' || s.back() == '(')) {
        s.pop_back();
    }
    if (s.starts_with("using namespace ")) {
        s.erase(0, 16);
    } else if (s.starts_with("using ")) {
        s.erase(0, 6);
    }
    if (const auto p = s.rfind("::"); p != std::string::npos) {
        s.erase(0, p + 2);
    }
    if (const auto p = s.rfind('.'); p != std::string::npos) {
        s.erase(0, p + 1);
    }
    if (const auto p = s.rfind("->"); p != std::string::npos) {
        s.erase(0, p + 2);
    }
    return trim_copy(s);
}

std::vector<std::string> resolve_import_targets(
    const ParseResult& file, const Reference& ref,
    const std::unordered_map<std::string, std::size_t>& file_nodes,
    const std::vector<ParseResult>& all_files) {
    std::vector<std::string> matches;
    const std::string& hint = ref.target_hint;
    if (hint.empty()) {
        return matches;
    }

    const std::filesystem::path current_dir = std::filesystem::path(file.path).parent_path();

    if (file.language == "c" || file.language == "cpp") {
        for (const auto& other : all_files) {
            const std::filesystem::path cand(other.path);
            if (cand.filename().generic_string() == hint ||
                cand.lexically_normal() == (current_dir / hint).lexically_normal() ||
                other.path == hint) {
                matches.push_back(other.path);
            }
        }
    } else if (file.language == "python") {
        std::string mod = hint;
        while (!mod.empty() && mod.front() == '.') {
            mod.erase(0, 1);
        }
        std::replace(mod.begin(), mod.end(), '.', '/');
        if (!mod.empty()) {
            const std::string py_file = mod + ".py";
            const std::string init_file = mod + "/__init__.py";
            for (const auto& other : all_files) {
                if (other.path == py_file || other.path == init_file ||
                    other.path.ends_with("/" + py_file) ||
                    other.path.ends_with("/" + init_file)) {
                    matches.push_back(other.path);
                }
            }
        }
    } else {
        // JS / TS / TSX relative or @/ alias resolution
        std::string spec = hint;
        if (spec.starts_with("@/")) {
            spec = spec.substr(2);
        }
        const bool is_relative = spec.starts_with("./") || spec.starts_with("../");
        const std::filesystem::path base =
            is_relative ? (current_dir / spec).lexically_normal()
                        : std::filesystem::path(spec).lexically_normal();
        const std::string base_str = base.generic_string();
        static constexpr std::string_view kExts[] = {"",        ".ts",      ".tsx",
                                                     ".js",      ".jsx",     "/index.ts",
                                                     "/index.tsx", "/index.js"};
        for (const auto ext : kExts) {
            const std::string candidate = base_str + std::string(ext);
            if (file_nodes.contains(candidate)) {
                matches.push_back(candidate);
            }
        }
    }
    return matches;
}

} // namespace

void resolve_and_build_graph(IndexResult& out) {
    std::unordered_map<std::string, std::vector<std::size_t>> sym_by_name;
    std::unordered_map<std::string, std::vector<std::size_t>> sym_by_qname;
    std::unordered_map<std::string, std::size_t> sym_by_local_id;
    std::unordered_map<std::string, std::size_t> file_node_idx;

    for (const auto& f : out.files) {
        const std::string fnode_id = "file:" + f.path;
        file_node_idx[f.path] = out.nodes.size();
        out.nodes.push_back({fnode_id, f.path, "file", f.path, f.language, {1, 1, 0}});

        for (const auto& s : f.symbols) {
            const std::string snode_id = "symbol:" + f.path + ":" + s.id;
            const std::size_t idx = out.nodes.size();
            sym_by_name[s.name].push_back(idx);
            sym_by_qname[s.qualified_name].push_back(idx);
            sym_by_local_id[f.path + "|" + s.id] = idx;
            out.nodes.push_back(
                {snode_id, s.name, std::string(to_string(s.kind)), f.path, f.language, s.start});
            out.edges.push_back(
                {fnode_id, snode_id, "defines", "resolved", s.name, s.start.line});
        }
    }

    // Track resolved file imports per file to narrow cross-file symbol resolution conservatively.
    std::unordered_map<std::string, std::unordered_set<std::string>> imported_files_by_file;

    // Pass 1: Resolve file-level includes and imports
    for (const auto& f : out.files) {
        const std::string from_file_id = out.nodes[file_node_idx[f.path]].id;
        for (const auto& r : f.references) {
            if (r.kind != "include" && r.kind != "import") {
                continue;
            }
            if (r.target_hint.empty()) {
                continue;
            }
            auto targets = resolve_import_targets(f, r, file_node_idx, out.files);
            if (targets.size() == 1) {
                const std::string& target_path = targets[0];
                imported_files_by_file[f.path].insert(target_path);
                out.edges.push_back({from_file_id, out.nodes[file_node_idx[target_path]].id,
                                     r.kind, "resolved", r.text, r.start.line});
            } else if (targets.empty()) {
                out.edges.push_back({from_file_id, "unresolved:file:" + r.target_hint, r.kind,
                                     "unresolved", r.text, r.start.line});
            } else {
                out.edges.push_back({from_file_id, "ambiguous:file:" + r.target_hint, r.kind,
                                     "ambiguous", r.text, r.start.line});
            }
        }
    }

    auto resolve_symbol_candidates = [&](const std::string& from_file,
                                         const std::string& key) -> std::vector<std::size_t> {
        if (key.empty()) {
            return {};
        }
        // Check qualified name first
        if (auto qit = sym_by_qname.find(key); qit != sym_by_qname.end() && qit->second.size() == 1) {
            return qit->second;
        }
        auto nit = sym_by_name.find(key);
        if (nit == sym_by_name.end()) {
            return {};
        }
        if (nit->second.size() == 1) {
            return nit->second;
        }

        // Narrow to same file or explicitly imported files
        std::vector<std::size_t> scoped;
        const auto imp_it = imported_files_by_file.find(from_file);
        for (std::size_t idx : nit->second) {
            const std::string& cand_file = out.nodes[idx].file;
            if (cand_file == from_file ||
                (imp_it != imported_files_by_file.end() && imp_it->second.contains(cand_file))) {
                scoped.push_back(idx);
            }
        }
        if (!scoped.empty()) {
            return scoped;
        }
        return nit->second;
    };

    // Pass 2: Resolve calls and inheritance relationships conservatively
    for (const auto& f : out.files) {
        const std::string from_file_id = out.nodes[file_node_idx[f.path]].id;

        for (const auto& inh : f.inheritance) {
            const auto child_it = sym_by_local_id.find(f.path + "|" + inh.child_symbol_id);
            if (child_it == sym_by_local_id.end()) {
                continue;
            }
            const std::string& child_node_id = out.nodes[child_it->second].id;
            const std::string base_key = base_symbol_name(inh.base_name);
            auto candidates = resolve_symbol_candidates(f.path, base_key);
            if (candidates.size() == 1) {
                const auto& target = out.nodes[candidates[0]];
                out.edges.push_back({child_node_id, target.id, inh.edge_kind, "resolved",
                                     inh.base_name, inh.line});
            } else if (candidates.empty()) {
                out.edges.push_back({child_node_id, "unresolved:symbol:" + base_key,
                                     inh.edge_kind, "unresolved", inh.base_name, inh.line});
            } else {
                out.edges.push_back({child_node_id, "ambiguous:symbol:" + base_key, inh.edge_kind,
                                     "ambiguous", inh.base_name, inh.line});
            }
        }

        for (const auto& r : f.references) {
            if (r.kind != "call") {
                continue;
            }
            const std::string key = base_symbol_name(r.text);
            if (key.empty()) {
                continue;
            }
            std::string from_id = from_file_id;
            if (!r.enclosing_symbol_id.empty()) {
                if (auto sit = sym_by_local_id.find(f.path + "|" + r.enclosing_symbol_id);
                    sit != sym_by_local_id.end()) {
                    from_id = out.nodes[sit->second].id;
                }
            }

            auto candidates = resolve_symbol_candidates(f.path, key);
            if (candidates.size() == 1) {
                const auto& target = out.nodes[candidates[0]];
                out.edges.push_back(
                    {from_id, target.id, "call", "resolved", r.text, r.start.line});
                if (target.file != f.path) {
                    out.edges.push_back({from_file_id, out.nodes[file_node_idx[target.file]].id,
                                         "call_dependency", "resolved", r.text, r.start.line});
                }
            } else if (candidates.empty()) {
                out.edges.push_back({from_id, "unresolved:symbol:" + key, "call", "unresolved",
                                     r.text, r.start.line});
            } else {
                out.edges.push_back({from_id, "ambiguous:symbol:" + key, "call", "ambiguous",
                                     r.text, r.start.line});
            }
        }
    }

    for (std::size_t i = 0; i < out.edges.size(); ++i) {
        const auto& e = out.edges[i];
        if (e.status == "resolved") {
            out.outgoing[e.from].push_back(i);
            out.incoming[e.to].push_back(i);
        }
    }
}

} // namespace code_engine::detail

namespace code_engine {

std::vector<std::string> traverse_dependencies(const IndexResult& idx, std::string_view start,
                                               bool reverse, std::size_t max_depth,
                                               bool use_dfs) {
    std::unordered_set<std::string> seen{std::string(start)};
    std::vector<std::string> result;
    const auto& adjacency = reverse ? idx.incoming : idx.outgoing;

    if (!use_dfs) {
        std::queue<std::pair<std::string, std::size_t>> q;
        q.push({std::string(start), 0});
        while (!q.empty()) {
            const auto [cur, depth] = q.front();
            q.pop();
            if (max_depth > 0 && depth >= max_depth) {
                continue;
            }
            const auto it = adjacency.find(cur);
            if (it == adjacency.end()) {
                continue;
            }
            for (std::size_t edge_idx : it->second) {
                const auto& e = idx.edges[edge_idx];
                if (e.kind == "defines") {
                    continue;
                }
                const std::string& next = reverse ? e.from : e.to;
                if (seen.insert(next).second) {
                    result.push_back(next);
                    q.push({next, depth + 1});
                }
            }
        }
        return result;
    }

    std::vector<std::pair<std::string, std::size_t>> stack;
    stack.push_back({std::string(start), 0});
    while (!stack.empty()) {
        const auto [cur, depth] = stack.back();
        stack.pop_back();
        if (max_depth > 0 && depth >= max_depth) {
            continue;
        }
        const auto it = adjacency.find(cur);
        if (it == adjacency.end()) {
            continue;
        }
        for (std::size_t edge_idx : it->second) {
            const auto& e = idx.edges[edge_idx];
            if (e.kind == "defines") {
                continue;
            }
            const std::string& next = reverse ? e.from : e.to;
            if (seen.insert(next).second) {
                result.push_back(next);
                stack.push_back({next, depth + 1});
            }
        }
    }
    return result;
}

} // namespace code_engine
