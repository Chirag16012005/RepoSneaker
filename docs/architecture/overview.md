# RepoSneaker Architecture Overview

## Core Vision

RepoSneaker analyzes software repositories using deterministic program analysis first and language models second. Every future repository query must be scoped to an authorized repository ID and an indexed commit SHA, and every future answer must cite verifiable source spans.

## High-Level Component Boundaries

| Component | Runtime / Tech | Responsibility |
| :--- | :--- | :--- |
| `apps/web` | Next.js (App Router), React, TypeScript | Developer UI, source inspection, architecture graph view, change-impact reports, live service diagnostics. |
| `apps/api` | NestJS, Node.js 22, TypeScript | Public REST API (`/api/v1`), validation, authorization, SSE streaming, job orchestration, Swagger docs. |
| `services/code-engine` | C++20, CMake, Tree-sitter (Phase 1) | Platform-independent static library for AST parsing, symbol extraction, chunking, and dependency graphs. Must not depend on Node.js. |
| `services/bindings/node-addon` | N-API, `node-addon-api` (planned) | Thin native bridge marshaling requests between Node.js and `code_engine`. |
| `services/ai-service` | Python 3.12 (`uv`), FastAPI | Hybrid retrieval fusion, embedding generation, cross-encoder reranking, LangGraph orchestration, ML evaluation. |
| `services/workers` | BullMQ, Node.js (planned) | Async cloning, commit-pinned indexing, embedding persistence, and impact jobs. |
| PostgreSQL 16 | `pgvector`, `pg_trgm`, FTS | Primary system of record for metadata, chunks, vectors, lexical indexes, and adjacency-list graph edges. |
| Redis 7 | Redis | Job queue backend for BullMQ and short-lived caching. |

## Security & Correctness Principles

1. **Untrusted input:** Connected repository contents are strictly treated as untrusted data. RepoSneaker never executes code from target repositories.
2. **Authorization & commit scoping:** All future retrieval and graph queries require both repository authorization and an explicit indexed commit SHA.
3. **Edge fidelity:** Dependency and call-graph edges explicitly distinguish `resolved`, `ambiguous`, and `unresolved` relationships rather than guessing.
4. **Deterministic first:** Parsing, chunking, symbol resolution, diff parsing, and graph traversal are deterministic; LLMs are reserved for synthesis and multi-step investigation.
5. **Reproducible evidence:** No benchmark or accuracy numbers are reported without committed evaluation scripts and reproducible datasets.
