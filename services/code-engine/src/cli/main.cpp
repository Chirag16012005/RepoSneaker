#include "code_engine/analysis.hpp"
#include "code_engine/engine.hpp"
#include <charconv>
#include <system_error>
#include <fstream>
#include <iostream>
#include <iterator>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace {

constexpr std::string_view kUsage =
    "Usage: code_engine_cli parse <file> | index|graph <repository> [--exclude <pattern>...] | "
    "deps <repository> <node-id> [--reverse] [--exclude <pattern>...] | version | --version";

bool parse_optional_flags(
    int argc,
    char** argv,
    int start_index,
    code_engine::ScanOptions& options,
    bool* reverse = nullptr
) {
    for (int i = start_index; i < argc; ++i) {
        const std::string_view arg = argv[i];

        if (reverse != nullptr && arg == "--reverse") {
            *reverse = true;
            continue;
        }

        if (arg == "--exclude") {
            if (i + 1 >= argc) {
                std::cerr << "Missing value for --exclude\n";
                return false;
            }

            options.exclusions.emplace_back(argv[++i]);
            continue;
        }

        if (arg == "--max-files" ||
            arg == "--max-file-bytes" ||
            arg == "--max-chunk-chars") {

            if (i + 1 >= argc) {
                std::cerr << "Missing value for " << arg << '\n';
                return false;
            }

            const std::string_view raw = argv[++i];
            std::uint64_t value{};

            const auto [ptr, ec] = std::from_chars(
                raw.data(),
                raw.data() + raw.size(),
                value
            );

            if (ec != std::errc{} ||
                ptr != raw.data() + raw.size() ||
                value == 0) {
                std::cerr << "Invalid numeric value for "
                          << arg << '\n';
                return false;
            }

            if (arg == "--max-files" &&
                value >= 10 && value <= 100000) {
                options.max_files = static_cast<std::size_t>(value);
            } else if (arg == "--max-file-bytes" &&
                       value >= 1024 && value <= 10485760) {
                options.max_file_bytes = value;
            } else if (arg == "--max-chunk-chars" &&
                       value >= 400 && value <= 100000) {
                options.max_chunk_chars = static_cast<std::size_t>(value);
            } else {
                std::cerr << "Value out of range for "
                          << arg << '\n';
                return false;
            }

            continue;
        }

        std::cerr << "Unknown argument: " << arg << '\n';
        return false;
    }

    return true;
}

} // namespace

int main(int argc, char** argv) {
    try {
        if (argc < 2) {
            std::cerr << kUsage << '\n';
            return 2;
        }

        const std::string_view command = argv[1];

        if ((command == "version" || command == "--version" || command == "-v") && argc == 2) {
            std::cout << code_engine::get_engine_banner() << '\n';
            return 0;
        }

        if ((command == "--help" || command == "-h") && argc == 2) {
            std::cout << kUsage << '\n';
            return 0;
        }

        if (command == "parse" && argc == 3) {
            std::ifstream input(argv[2], std::ios::binary);
            if (!input) {
                throw std::runtime_error("cannot open input file");
            }
            const std::string source((std::istreambuf_iterator<char>(input)), {});
            std::cout << code_engine::to_json(code_engine::parse_source(
                             source, code_engine::detect_language(argv[2]), argv[2]))
                      << '\n';
            return 0;
        }

        if ((command == "index" || command == "graph") && argc >= 3) {
            code_engine::ScanOptions options;
            if (!parse_optional_flags(argc, argv, 3, options)) {
                return 2;
            }
            auto index = code_engine::index_repository(argv[2], options);
            std::cout << code_engine::to_json(index) << '\n';
            return 0;
        }

        if (command == "deps" && argc >= 4) {
            bool reverse = false;
            std::vector<std::string> exclusions;
            if (!parse_optional_flags(argc, argv, 4, options, &reverse)) {
                return 2;
            }
            auto index = code_engine::index_repository(argv[2], options);
            const auto found = code_engine::traverse_dependencies(index, argv[3], reverse);
            std::cout << "[";
            for (std::size_t i = 0; i < found.size(); ++i) {
                if (i) {
                    std::cout << ',';
                }
                std::cout << '"' << found[i] << '"';
            }
            std::cout << "]\n";
            return 0;
        }

        std::cerr << "Invalid command or arguments\n" << kUsage << '\n';
        return 2;
    } catch (const std::exception& e) {
        std::cerr << "error: " << e.what() << '\n';
        return 1;
    }
}
