#include "code_engine/analysis.hpp"
#include "ast/internal.hpp"

#include <algorithm>
#include <cctype>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <stdexcept>
#include <string>
#include <string_view>
#include <unordered_set>
#include <vector>

namespace code_engine {
namespace {

std::string to_lower_copy(std::string_view sv) {
    std::string out(sv);
    std::transform(out.begin(), out.end(), out.begin(),
                   [](unsigned char c) { return static_cast<char>(std::tolower(c)); });
    return out;
}

std::string trim_copy(std::string_view sv) {
    const auto first = sv.find_first_not_of(" \t\r\n");
    if (first == std::string_view::npos) {
        return {};
    }
    const auto last = sv.find_last_not_of(" \t\r\n");
    return std::string(sv.substr(first, last - first + 1));
}

bool glob_match(std::string_view pattern, std::string_view text) {
    std::size_t p = 0, t = 0, star = std::string_view::npos, match = 0;
    while (t < text.size()) {
        if (p < pattern.size() && (pattern[p] == '?' || pattern[p] == text[t])) {
            ++p;
            ++t;
        } else if (p < pattern.size() && pattern[p] == '*') {
            star = p++;
            match = t;
        } else if (star != std::string_view::npos) {
            p = star + 1;
            t = ++match;
        } else {
            return false;
        }
    }
    while (p < pattern.size() && pattern[p] == '*') {
        ++p;
    }
    return p == pattern.size();
}

bool is_sensitive_filename(std::string_view lower_name) {
    if (lower_name == ".env.example" || lower_name == ".env.template") {
        return false;
    }
    if (lower_name == ".env" || lower_name.starts_with(".env.")) {
        return true;
    }
    if (lower_name == "id_rsa" || lower_name == "id_ed25519" || lower_name == "id_ecdsa" ||
        lower_name.ends_with(".pem") || lower_name.ends_with(".key") ||
        lower_name.ends_with(".p12") || lower_name.ends_with(".pfx") ||
        lower_name.ends_with(".keystore")) {
        return true;
    }
    if (lower_name.find("secret") != std::string_view::npos ||
        lower_name.find("credentials") != std::string_view::npos) {
        return lower_name.ends_with(".json") || lower_name.ends_with(".yaml") ||
               lower_name.ends_with(".yml") || lower_name.ends_with(".toml") ||
               lower_name.ends_with(".ini") || lower_name.ends_with(".cfg");
    }
    return false;
}

bool is_excluded_directory_name(std::string_view name) {
    static const std::unordered_set<std::string_view> kIgnoredDirs{
        ".git",        "node_modules", "build",    "dist",      "out",         ".next",
        ".turbo",      "target",       "vendor",   "third_party", ".vs",       ".venv",
        "venv",        "__pycache__",  ".pytest_cache", ".ruff_cache", "coverage",
        ".pnpm-store", ".idea",        ".cache"};
    return kIgnoredDirs.contains(name);
}

bool matches_gitignore(const std::filesystem::path& rel,
                       const std::vector<std::string>& gitignore_rules) {
    const std::string rel_str = rel.generic_string();
    const std::string fname = rel.filename().generic_string();
    bool ignored = false;

    for (auto pat : gitignore_rules) {
        pat = trim_copy(pat);
        if (pat.empty() || pat[0] == '#') {
            continue;
        }
        bool negate = false;
        if (pat[0] == '!') {
            negate = true;
            pat.erase(0, 1);
        }
        if (pat.empty()) {
            continue;
        }
        if (pat.back() == '/') {
            pat.pop_back();
        }
        if (!pat.empty() && pat.front() == '/') {
            pat.erase(0, 1);
        }

        bool matched = false;
        if (pat.find('/') == std::string::npos) {
            if (glob_match(pat, fname)) {
                matched = true;
            } else {
                for (const auto& part : rel) {
                    if (glob_match(pat, part.generic_string())) {
                        matched = true;
                        break;
                    }
                }
            }
        } else {
            if (glob_match(pat, rel_str) || rel_str.rfind(pat + "/", 0) == 0) {
                matched = true;
            }
        }

        if (matched) {
            ignored = !negate;
        }
    }
    return ignored;
}

bool is_within_root(const std::filesystem::path& candidate,
                    const std::filesystem::path& canonical_root) {
    std::error_code ec;
    auto canonical = std::filesystem::weakly_canonical(candidate, ec);
    if (ec) {
        return false;
    }
    auto rel = canonical.lexically_relative(canonical_root);
    if (rel.empty()) {
        return true;
    }
    for (const auto& part : rel) {
        if (part == "..") {
            return false;
        }
    }
    return true;
}

} // namespace

IndexResult index_repository(const std::filesystem::path& root,
                             const std::vector<std::string>& exclusions) {
    ScanOptions opts;
    opts.exclusions = exclusions;
    return index_repository(root, opts);
}

IndexResult index_repository(const std::filesystem::path& root, const ScanOptions& options) {
    IndexResult out;

    std::error_code ec;
    const auto base = std::filesystem::weakly_canonical(root, ec);
    if (ec || !std::filesystem::is_directory(base, ec)) {
        throw std::runtime_error("repository path is not a valid directory");
    }

    std::vector<std::string> gitignore_rules;
    if (std::ifstream gi(base / ".gitignore"); gi) {
        std::string line;
        while (std::getline(gi, line)) {
            gitignore_rules.push_back(std::move(line));
        }
    }

    std::filesystem::recursive_directory_iterator it(
        base, std::filesystem::directory_options::skip_permission_denied, ec);
    const std::filesystem::recursive_directory_iterator end;

    for (; it != end; it.increment(ec)) {
        if (ec) {
            ec.clear();
            continue;
        }

        // Never follow symlinks outside repository root or into cycles.
        const auto sym_status = std::filesystem::symlink_status(it->path(), ec);
        if (ec || std::filesystem::is_symlink(sym_status)) {
            if (it->is_directory(ec)) {
                it.disable_recursion_pending();
            }
            ++out.skipped;
            continue;
        }

        if (!is_within_root(it->path(), base)) {
            if (it->is_directory(ec)) {
                it.disable_recursion_pending();
            }
            ++out.skipped;
            continue;
        }

        const auto rel = std::filesystem::relative(it->path(), base, ec);
        if (ec) {
            ec.clear();
            continue;
        }
        const std::string rel_generic = rel.generic_string();
        const std::string fname = rel.filename().generic_string();
        const std::string lower_fname = to_lower_copy(fname);

        bool excluded = false;
        if (it->is_directory(ec) && is_excluded_directory_name(fname)) {
            excluded = true;
        }
        if (!excluded) {
            for (const auto& pat : options.exclusions) {
                if (!pat.empty() &&
                    (rel_generic.find(pat) != std::string::npos || glob_match(pat, fname))) {
                    excluded = true;
                    break;
                }
            }
        }
        if (!excluded && matches_gitignore(rel, gitignore_rules)) {
            excluded = true;
        }

        if (excluded) {
            if (it->is_directory(ec)) {
                it.disable_recursion_pending();
            }
            continue;
        }

        if (!it->is_regular_file(ec)) {
            continue;
        }

        if (is_sensitive_filename(lower_fname)) {
            ++out.skipped;
            continue;
        }

        if (out.files.size() >= options.max_files) {
            ++out.skipped;
            continue;
        }

        const auto fsize = it->file_size(ec);
        if (ec || fsize > options.max_file_bytes) {
            ++out.skipped;
            continue;
        }

        Language lang = Language::unknown;
        try {
            lang = detect_language(it->path());
        } catch (...) {
            ++out.skipped;
            continue;
        }

        std::ifstream input(it->path(), std::ios::binary);
        if (!input) {
            ++out.skipped;
            continue;
        }
        std::string src((std::istreambuf_iterator<char>(input)), {});
        if (src.find('\0') != std::string::npos) {
            ++out.skipped;
            continue;
        }

        out.files.push_back(parse_source(src, lang, rel_generic, options.max_chunk_chars,
                                         options.chunk_overlap_lines));
    }

    detail::resolve_and_build_graph(out);
    return out;
}

} // namespace code_engine
