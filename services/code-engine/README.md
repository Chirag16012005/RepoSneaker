# Code Engine (`services/code-engine`)

Platform-independent C++20 static library (`code_engine`) and standalone CLI executable (`code_engine_cli`).

## Phase 0 Scope

- Static library exposing `code_engine::get_engine_info()` and `code_engine::get_engine_banner()` (no `main()` in the library).
- CLI executable printing engine name and version.
- CMake build with portable compiler flags and `CMakePresets.json` (`windows-msvc-vs2026` and `portable-debug`).
- Initial CTest unit test target (`code_engine_tests`). GoogleTest will be integrated in Phase 1.

Tree-sitter parsing and N-API bindings are intentionally deferred to Phase 1+.
