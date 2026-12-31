#include "code_engine/analysis.hpp"
#include "code_engine/engine.hpp"

#include <algorithm>
#include <filesystem>
#include <fstream>
#include <iostream>
#include <string>
#include <string_view>

namespace {

int expect(bool condition, std::string_view message) {
    if (!condition) {
        std::cerr << "FAIL: " << message << '\n';
        return 1;
    }
    return 0;
}

bool has_symbol(const code_engine::ParseResult& r, std::string_view name,
                code_engine::SymbolKind kind) {
    return std::any_of(r.symbols.begin(), r.symbols.end(), [&](const auto& s) {
        return s.name == name && s.kind == kind;
    });
}

} // namespace

int main() {
    int failures = 0;

    // 1. Engine metadata
    const auto info = code_engine::get_engine_info();
    failures += expect(info.name == "RepoSneaker Code Engine", "unexpected engine name");
    failures += expect(info.version == "0.1.0", "unexpected engine version");
    failures += expect(code_engine::get_engine_banner() == "RepoSneaker Code Engine v0.1.0",
                       "unexpected banner");

    // 2. C++ parsing + inheritance
    {
        const auto res = code_engine::parse_source(
            "namespace core { class Base {}; class Derived : public Base { int run() { return 1; } }; }",
            code_engine::Language::cpp, "demo.cpp");
        failures += expect(!res.has_errors, "C++ valid source should parse cleanly");
        failures += expect(has_symbol(res, "Base", code_engine::SymbolKind::class_), "C++ Base");
        failures +=
            expect(has_symbol(res, "Derived", code_engine::SymbolKind::class_), "C++ Derived");
        failures += expect(has_symbol(res, "run", code_engine::SymbolKind::method), "C++ method");
        failures += expect(!res.inheritance.empty() && res.inheritance[0].base_name == "Base",
                           "C++ inheritance extracted");
    }

    // 3. C parsing
    {
        const auto res = code_engine::parse_source("int add_c(int a, int b) { return a + b; }",
                                                   code_engine::Language::c, "calc.c");
        failures += expect(!res.has_errors, "C valid source should parse cleanly");
        failures +=
            expect(has_symbol(res, "add_c", code_engine::SymbolKind::function), "C function");
    }

    // 4. Python parsing + imports + inheritance
    {
        const auto res = code_engine::parse_source(
            "from auth.base import BaseAuth\n"
            "class TokenAuth(BaseAuth):\n"
            "    def verify(self, token):\n"
            "        return helper(token)\n",
            code_engine::Language::python, "auth/token.py");
        failures += expect(!res.has_errors, "Python valid source should parse cleanly");
        failures +=
            expect(has_symbol(res, "TokenAuth", code_engine::SymbolKind::class_), "Py class");
        failures +=
            expect(has_symbol(res, "verify", code_engine::SymbolKind::method), "Py method");
        failures += expect(!res.inheritance.empty() && res.inheritance[0].base_name == "BaseAuth",
                           "Py base class");
    }

    // 5. TypeScript / TSX / JavaScript parsing + malformed graceful handling
    {
        const auto ts_res = code_engine::parse_source(
            "import { Repo } from './repo';\n"
            "export interface AuthService { check(): boolean; }\n"
            "export class JwtAuth extends Repo implements AuthService {\n"
            "  verifyToken() { return helper(); }\n"
            "}\n"
            "const fastArrow = () => verifyToken();\n",
            code_engine::Language::typescript, "src/auth.ts");
        failures += expect(!ts_res.has_errors, "TS valid source should parse cleanly");
        failures += expect(has_symbol(ts_res, "AuthService", code_engine::SymbolKind::interface_),
                           "TS interface");
        failures +=
            expect(has_symbol(ts_res, "JwtAuth", code_engine::SymbolKind::class_), "TS class");
        failures += expect(has_symbol(ts_res, "verifyToken", code_engine::SymbolKind::method),
                           "TS method");
        failures += expect(has_symbol(ts_res, "fastArrow", code_engine::SymbolKind::function),
                           "TS arrow function");

        const auto broken = code_engine::parse_source(
            "function ok() { return 2; }\nfunction broken( { return 1;\n",
            code_engine::Language::javascript, "bad.js");
        failures += expect(broken.has_errors, "Malformed JS should flag has_errors");
        failures += expect(has_symbol(broken, "ok", code_engine::SymbolKind::function),
                           "Malformed JS still extracts valid symbols");
    }

    // 6. Oversized chunk splitting
    {
        std::string big = "def big_fn():\n";
        for (int i = 0; i < 60; ++i) {
            big += "    value = value + 1\n";
        }
        const auto res = code_engine::parse_source(big, code_engine::Language::python, "big.py",
                                                   450, 2);
        failures += expect(res.chunks.size() > 1, "Oversized function should split into chunks");
        failures += expect(res.chunks[0].symbol_name == "big_fn", "Chunk keeps symbol metadata");
    }

    // 7. End-to-end repository indexing, exclusions, cross-file graph & BFS/DFS cycle safety
    {
        const auto temp_dir = std::filesystem::temp_directory_path() / "reposneaker_engine_test";
        std::filesystem::remove_all(temp_dir);
        std::filesystem::create_directories(temp_dir / "src");
        {
            std::ofstream f(temp_dir / ".env");
            f << "SECRET=do_not_index\n";
        }
        {
            std::ofstream f(temp_dir / "src" / "a.ts");
            f << "import { bFn } from './b';\nexport function aFn() { return bFn(); }\n";
        }
        {
            std::ofstream f(temp_dir / "src" / "b.ts");
            f << "import { aFn } from './a';\nexport function bFn() { return aFn(); }\n";
        }

        const auto idx = code_engine::index_repository(temp_dir);
        std::filesystem::remove_all(temp_dir);

        failures += expect(idx.files.size() == 2, "Only the 2 TS files should be indexed (not .env)");
        const auto bfs = code_engine::traverse_dependencies(idx, "file:src/a.ts", false, 4, false);
        const auto dfs = code_engine::traverse_dependencies(idx, "file:src/a.ts", false, 4, true);
        failures += expect(!bfs.empty() && bfs[0] == "file:src/b.ts", "BFS resolves cycle cleanly");
        failures += expect(!dfs.empty() && dfs[0] == "file:src/b.ts", "DFS resolves cycle cleanly");
    }

    if (failures > 0) {
        return 1;
    }
    std::cout << "PASS: all C++20 code_engine tests\n";
    return 0;
}
