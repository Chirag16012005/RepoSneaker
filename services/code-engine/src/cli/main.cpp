#include "code_engine/analysis.hpp"
#include "code_engine/engine.hpp"

#include <fstream>
#include <iostream>
#include <iterator>
#include <stdexcept>
#include <vector>

int main(int argc, char** argv) {
    try {
        if (argc < 2) { std::cerr << "Usage: code_engine_cli parse <file> | index|graph <repository> [--exclude <pattern>...] | deps <repository> <node-id> [--reverse] [--exclude <pattern>...] | version\n"; return 2; }
        const std::string command = argv[1];
        if (command == "parse" && argc == 3) {
            std::ifstream input(argv[2], std::ios::binary); if (!input) throw std::runtime_error("cannot open input file");
            const std::string source((std::istreambuf_iterator<char>(input)), {});
            std::cout << code_engine::to_json(code_engine::parse_source(source, code_engine::detect_language(argv[2]), argv[2])) << '\n';
            return 0;
        }
        if ((command == "index" || command == "graph") && argc >= 3) {
            std::vector<std::string> exclusions;
            for (int i=3;i<argc;++i) if (std::string(argv[i]) == "--exclude" && i+1<argc) exclusions.emplace_back(argv[++i]);
            auto index = code_engine::index_repository(argv[2], exclusions);
            std::cout << code_engine::to_json(index) << '\n';
            return 0;
        }
        if (command == "deps" && argc >= 4) {
            bool reverse = false; std::vector<std::string> exclusions;
            for (int i=4;i<argc;++i) { const std::string arg=argv[i]; if(arg=="--reverse") reverse=true; else if(arg=="--exclude" && i+1<argc) exclusions.emplace_back(argv[++i]); }
            auto index = code_engine::index_repository(argv[2], exclusions);
            const auto found = code_engine::traverse_dependencies(index, argv[3], reverse);
            std::cout << "["; for (std::size_t i=0;i<found.size();++i) { if (i) std::cout << ','; std::cout << '"' << found[i] << '"'; } std::cout << "]\n"; return 0;
        }
        if (command == "version") { std::cout << code_engine::get_engine_banner() << '\n'; return 0; }
        std::cerr << "Invalid command or arguments\n"; return 2;
    } catch (const std::exception& e) { std::cerr << "error: " << e.what() << '\n'; return 1; }
}
