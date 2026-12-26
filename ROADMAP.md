# RepoSneaker Roadmap

## Phase 0 — Project Foundation *(Complete)*

- [x] Monorepo root workspace (`pnpm`), formatting, `.gitignore`, `.editorconfig`, `.env.example`.
- [x] Next.js App Router frontend with dark/light theme, core routes, reusable components, honest empty states, and live API health status.
- [x] NestJS backend API on port `4000` (`/api/v1/health`, Zod env validation, error filter, structured logging, CORS, Swagger, graceful shutdown, unit + e2e tests).
- [x] Platform-independent C++20 static library, CLI, CMake presets (VS 2026 + portable), and CTest unit tests.
- [x] `uv`-managed Python 3.12 FastAPI AI service foundation (`/health`, Pydantic settings, pytest, Ruff).
- [x] Docker Compose configuration for PostgreSQL 16 (`pgvector`, `pg_trgm`) and Redis bound to `127.0.0.1`.
- [x] Architecture documentation, initial ADRs, Windows setup guide, and GitHub Actions CI workflows.

## Phase 1 — Custom C++20 Tree-sitter Code Intelligence Engine *(In progress)*

- [x] Integrate pinned Tree-sitter C runtime and C++ grammar with CMake FetchContent.
- [x] Implement RAII parser wrapper, recursive traversal, normalized source locations, and JSON serialization.
- [x] Extract C++ function definitions, classes, structs, namespaces, includes, using declarations, and call expressions.
- [x] Scan repositories, skip common generated/dependency/build folders, and support basic root `.gitignore` exclusions.
- [x] Build per-index symbol IDs, file/symbol adjacency edges, initial name-based reference resolution, and forward/reverse BFS.
- [ ] Add TypeScript, JavaScript, and Python grammars.
- [ ] Improve C++ overload, namespace, template, macro, and include-path resolution; implement complete Git ignore semantics.
- [ ] Add focused parser/resolution tests and reproducible benchmarks in a later verification pass.

## Phase 2 — Node-API Bindings, Database Schema & Ingestion Pipeline

- Thin N-API / `node-addon-api` bridge in `services/bindings/node-addon` and `packages/code-engine-sdk`.
- Drizzle ORM schema + SQL migrations in `packages/database` (`pgvector`, FTS, `pg_trgm`, adjacency-list graph tables).
- GitHub App read-only repository access and commit-pinned BullMQ ingestion workers.

## Phase 3 — Hybrid Retrieval & Reranking

- Semantic vector retrieval, PostgreSQL Full Text Search, trigram/symbol lookup, and graph expansion.
- Reciprocal Rank Fusion (RRF) and cross-encoder reranking inside `services/ai-service`.
- Offline retrieval evaluation harness (`evaluation/datasets`, `evaluation/benchmarks`).

## Phase 4 — Multi-Step Investigation & Change-Impact Analysis

- LangGraph multi-step investigation agent enforcing repository + commit scoping and verifiable citations.
- SSE streaming endpoints in `apps/api` and grounded repository chat UI.
- Git diff parsing, blast-radius traversal across dependency edges, and impacted-test identification.

## Phase 5 — Production Hardening, Auth & Cloud Deployment

- Authentication, organizations, RBAC, and strict tenant/repository authorization guards.
- OpenTelemetry observability, structured traces, and AWS deployment templates.
- Full reproducible ML evaluation reports and systems latency/throughput benchmarks.
