# ADR-0002: Platform-Independent C++20 Tree-sitter Core Library

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

Fast, accurate AST parsing, symbol extraction, chunking, and cross-file reference analysis are the primary technical differentiators of RepoSneaker.

## Decision

Build `services/code-engine` as a standalone C++20 static library (`code_engine`) with zero dependency on Node.js, V8, or N-API. Expose a separate CLI executable (`code_engine_cli`) for direct inspection and benchmarking. Later phases will wrap it through a thin `services/bindings/node-addon` layer.

## Consequences

- The core library compiles and tests independently on Windows (MSVC / Visual Studio 2026) and Linux/macOS (GCC/Clang).
- Memory management uses RAII wrappers cleanly isolated from JavaScript garbage collection.
- Avoids hardcoding Visual Studio 2022 generator names in CMake presets.
