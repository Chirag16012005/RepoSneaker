# Node-API Addon Bindings (`services/bindings/node-addon`)

Planned for a later phase.

This package will expose the platform-independent C++20 `code_engine` static library to Node.js via N-API and `node-addon-api`.

## Scope Boundary

- Must remain a thin marshaling layer over `services/code-engine`.
- Must not contain core parsing, symbol resolution, or graph logic.
- Deferred until Phase 1 (Tree-sitter C++ engine) is complete.
