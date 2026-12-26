# RepoSneaker Code Engine

The engine is a C++20 library with a standalone CLI. It links Tree-sitter's pinned C runtime and C++ grammar through CMake FetchContent; the library does not depend on Node.js or Python and never executes indexed source.

## Implemented

- Parse C++ source files and in-memory strings with Tree-sitter RAII ownership.
- Recursively visit syntax trees to extract function definitions, classes, structs, namespaces, includes, using declarations, and call expressions.
- Preserve relative file paths, one-based line/column positions, byte offsets, signatures, scopes, and stable per-index symbol IDs.
- Produce syntax-node chunks for extracted definitions and a whole-file fallback chunk.
- Walk repositories, skip common generated/dependency/build directories, honor basic root `.gitignore` patterns, and accept exclusion patterns through the library API.
- Create file and symbol nodes, include and call edges, and mark reference edges `resolved`, `ambiguous`, or `unresolved`.
- Traverse resolved graph edges forward or backward with BFS.
- Serialize parse/index/graph results as JSON.

## Build on Windows

Run from the repository root in PowerShell with Visual Studio 2026 and the C++ workload installed. CMake downloads the pinned Tree-sitter sources the first time.

```powershell
cmake --preset windows-msvc-vs2026 -S services/code-engine
cmake --build services/code-engine/build/vs2026 --config Debug --target code_engine_cli
```

## CLI

```powershell
# Parse one C++ file
.\services\code-engine\build\vs2026\Debug\code_engine_cli.exe parse services\code-engine\src\cli\main.cpp

# Index the repository and return files, symbol nodes, and dependency edges as JSON
.\services\code-engine\build\vs2026\Debug\code_engine_cli.exe index .

# Add path-substring or filename exclusions
.\services\code-engine\build\vs2026\Debug\code_engine_cli.exe index . --exclude generated --exclude third_party

# `graph` is an alias for `index`
.\services\code-engine\build\vs2026\Debug\code_engine_cli.exe graph .

# Verify cross-file symbols and includes in the small sample files
.\services\code-engine\build\vs2026\Debug\code_engine_cli.exe index services\code-engine

# Traverse resolved dependencies; pass a node ID from index JSON
.\services\code-engine\build\vs2026\Debug\code_engine_cli.exe deps . "file:services/code-engine/src/cli/main.cpp"
.\services\code-engine\build\vs2026\Debug\code_engine_cli.exe deps . "file:services/code-engine/src/cli/main.cpp" --reverse
```

## Current limits

- Only C++ grammar is connected. The public `Language` enum is the extension point for Python, JavaScript, and TypeScript.
- Resolution uses exact symbol names and does not yet account for overload signatures, namespaces in call expressions, templates, macros, or C++ lookup rules. Duplicate names are marked ambiguous.
- Root `.gitignore` handling supports simple patterns, not the full Git ignore specification; nested ignore files and negation patterns are not applied.
- `#include` resolution matches indexed file names/relative paths and does not model compiler include paths or system headers.
- Chunks currently follow extracted definition spans; large definitions are not subdivided.
- The CLI's JSON is intended as a stable integration boundary, but N-API and database persistence are not implemented.
