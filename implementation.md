# RepoSneaker — Complete Implementation Reference

This document maps every implemented file, architecture boundary, database table, API endpoint, and service contract across the RepoSneaker monorepo as of **2026-12-28**.

---

## 1. Architecture Overview

```text
apps/web (Next.js 15, React 19, Tailwind, port 3000)
   │  REST + SSE (JWT Bearer)
   ▼
apps/api (NestJS 11, TypeScript, port 4000, /api/v1, Swagger /api/docs)
   ├── @reposneaker/shared-types     (Domain DTOs & engine types)
   ├── @reposneaker/contracts        (Zod validation schemas)
   ├── @reposneaker/database         (Drizzle ORM schema + SQL migration runner)
   ├── @reposneaker/code-engine-sdk  (N-API primary + CLI JSON fallback)
   │       └── services/bindings/node-addon (code_engine_napi.node, AsyncWorker)
   │               └── services/code-engine (C++20 + Tree-sitter C/C++/Py/JS/TS/TSX)
   ├── @reposneaker/workers          (Safe git clone/diff + BullMQ / inline indexing pipeline)
   │       ├── Redis (BullMQ, optional via QUEUE_DRIVER=inline)
   │       └── PostgreSQL 16/17 (pgvector, pg_trgm, FTS tsvector)
   └── HTTP + SSE (x-internal-token)
           ▼
services/ai-service (Python 3.12, uv, FastAPI, LangGraph, port 8001)
   ├── Embeddings (OpenAI / Google / Ollama / sentence-transformers + SHA-256 cache)
   ├── Hybrid Retrieval (pgvector cosine + FTS + pg_trgm symbol + 1-hop graph expansion)
   ├── Reciprocal Rank Fusion (RRF) & Reranking (CrossEncoder / Cohere / deterministic)
   └── LangGraph Investigator (plan → primary_retrieval → follow_up → synthesize)
```

---

## 2. Implemented Files by Component

### Root & CI
- `pnpm-workspace.yaml` — includes `apps/*`, `packages/*`, `services/workers`, `services/bindings/*`.
- `.env.example` — full env template (API, Auth/JWT, AES encryption key, Workspace safety limits, `QUEUE_DRIVER`, GitHub, AI Service on `8001`, LLM/Embedding/Reranker providers, Postgres, Redis).
- `.github/workflows/ci-cpp.yml` — builds/tests C++ engine on Windows & Linux and invokes `--version`, `version`, `parse sample_main.cpp` with explicit `$LASTEXITCODE` checks.
- `.github/workflows/ci-typescript.yml` — TypeScript typecheck/lint/build/test.
- `.github/workflows/ci-python.yml` — Ruff + pytest on Python 3.12 via `uv`.

### Shared Packages (`packages/`)
- `packages/shared-types/src/index.ts` — `SupportedLanguage`, `SymbolKind`, `EdgeStatus`, `EdgeKind`, `EngineParseResult`, `EngineIndexResult`, `RepositoryDto`, `SnapshotDto`, `IndexingJobDto`, `CitationDto`, `InvestigationStepDto`, `ChatMessageDto`, `ImpactAnalysisResultDto`.
- `packages/contracts/src/index.ts` — Zod schemas: `githubUrlSchema` (HTTPS `github.com/owner/repo` only), `registerSchema`, `loginSchema`, `importRepositorySchema`, `reindexRepositorySchema`, `graphQuerySchema`, `searchQuerySchema`, `chatMessageSchema`, `impactRequestSchema`, `updateProviderSettingsSchema`.
- `packages/database/src/schema.ts` — Drizzle ORM schema for 14 tables:
  1. `users`
  2. `user_provider_settings` (AES-256-GCM encrypted secrets)
  3. `repositories`
  4. `repository_snapshots`
  5. `indexing_jobs`
  6. `indexed_files`
  7. `symbols`
  8. `dependency_edges`
  9. `code_chunks` (generated `search_vector` `tsvector`)
  10. `embedding_cache` (`(content_sha256, model_name)` PK)
  11. `chunk_embeddings` (`pgvector` + partial HNSW indexes for 384/768/1024/1536 dims)
  12. `conversations`
  13. `messages`
  14. `impact_analyses`
- `packages/database/src/client.ts` — `createPool`, `createDb`.
- `packages/database/src/migrate.ts` — transactional SQL migration runner (`schema_migrations`).
- `packages/database/migrations/0001_initial.sql` — full DDL including `pgcrypto`, `vector`, `pg_trgm`, GIN trigram indexes, GIN FTS index, partial HNSW indexes.
- `packages/code-engine-sdk/src/index.ts` — `getCodeEngineStatus()`, `indexRepositoryWithEngine()` (uses `code_engine_napi.node` first, falls back to `code_engine_cli`), `parseSourceWithEngine()`.

### Native C++20 Engine & Bindings (`services/code-engine` & `services/bindings/node-addon`)
- `services/code-engine/CMakeLists.txt` — FetchContent pinned Tree-sitter runtime (`v0.25.10`) + C (`v0.23.4`), C++ (`v0.23.4`), Python (`v0.23.6`), JavaScript (`v0.23.1`), TypeScript/TSX (`v0.23.2`).
- `services/code-engine/include/code_engine/analysis.hpp` — public normalized IR types (`Language`, `Symbol`, `Reference`, `InheritanceRelation`, `Chunk`, `ParseResult`, `GraphNode`, `GraphEdge`, `ScanOptions`, `IndexResult`).
- `services/code-engine/src/ast/sha256.hpp` — dependency-free SHA-256 hex digest.
- `services/code-engine/src/ast/internal.hpp` — internal declarations for chunker and resolver.
- `services/code-engine/src/parser/parser.cpp` — RAII Tree-sitter wrappers, multi-language symbol/reference/inheritance extraction.
- `services/code-engine/src/chunker/chunker.cpp` — syntax-aware chunking with line-overlap splitting for oversized definitions.
- `services/code-engine/src/resolver/resolver.cpp` — safe recursive scanner (symlinks blocked, workspace-root boundary check, sensitive files `.env`/`.pem`/`.key`/credentials skipped, binary null-byte filter, `.gitignore` glob + negation, max files/bytes).
- `services/code-engine/src/callgraph/callgraph.cpp` — two-pass cross-file resolution (includes/imports first, then conservative symbol/inheritance/call resolution), `resolved`/`ambiguous`/`unresolved` status tagging, cycle-safe BFS & DFS traversal.
- `services/code-engine/src/engine.cpp` — engine metadata + JSON serialization.
- `services/code-engine/src/cli/main.cpp` — CLI commands: `parse`, `index`, `graph`, `deps [--reverse]`, `version`, `--version`, `-v`, `--help`, `-h` with strict flag validation.
- `services/code-engine/tests/engine_test.cpp` — 7 test groups (metadata, C++, C, Python, TS/malformed JS, chunk splitting, repo indexing + cycle BFS/DFS). **Passing.**
- `services/bindings/node-addon/src/addon.cpp` — thin N-API wrapper (`getEngineInfo`, `parseSource`, async `indexRepository` via `Napi::AsyncWorker`). **Compiled to `build/Release/code_engine_napi.node`.**

### Background Workers (`services/workers`)
- `services/workers/src/git-safety.ts` — `parseGithubUrl`, `resolveSafeWorkspaceDir`, `runGit` (hooks disabled, `protocol.file.allow=never`, no submodule recursion, token redaction), `cloneOrFetchAndCheckout`, `computeGitDiffSummary`.
- `services/workers/src/indexing-pipeline.ts` — full `processIndexingJob` pipeline (clone/fetch → commit deduplication → incremental diff detection → C++ engine → transactional Postgres persistence → `ai-service` embedding trigger).
- `services/workers/src/main.ts` — standalone BullMQ worker process (`reposneaker-repo-indexing`).

### Python AI Service (`services/ai-service`)
- `services/ai-service/pyproject.toml` — Python 3.12, `fastapi`, `httpx`, `langchain-core`, `langgraph`, `pgvector`, `psycopg[binary]`, `pydantic-settings`, `tiktoken`, `uvicorn[standard]`, optional `[ml]` (`sentence-transformers`).
- `services/ai-service/app/config.py` — validated settings.
- `services/ai-service/app/db.py` — psycopg3 connection context manager + pgvector registration + health check.
- `services/ai-service/app/embeddings/provider.py` — batched providers + SHA-256 `embedding_cache` + `chunk_embeddings` upsert.
- `services/ai-service/app/retrieval/hybrid.py` — `reciprocal_rank_fusion`, `semantic_search`, `lexical_fts_search`, `symbol_exact_search`, `expand_with_dependency_graph`, `hybrid_retrieve`.
- `services/ai-service/app/reranking/reranker.py` — CrossEncoder / Cohere / deterministic structural RRF tie-breaker.
- `services/ai-service/app/retrieval/context_builder.py` — `tiktoken`-based token budgeter with `<untrusted_repository_code>` fences.
- `services/ai-service/app/agents/llm.py` — OpenAI / Anthropic / Google Gemini / Ollama chat completions + SSE chunking helper.
- `services/ai-service/app/agents/tools.py` — `InvestigationToolkit` (10 read-only commit-scoped tools).
- `services/ai-service/app/agents/investigator.py` — LangGraph `StateGraph` (`plan` → `primary_retrieval` → conditional `follow_up` → `synthesize`) with strict prompt-injection & citation rules.
- `services/ai-service/app/main.py` — Endpoints: `GET /health`, `POST /embeddings/snapshot`, `POST /retrieve`, `POST /investigate`, `POST /investigate/stream` (protected by `x-internal-token` when configured).
- `services/ai-service/tests/test_retrieval_and_agent.py` — RRF, context budget, intent & LLM config tests. **All 4 pytest tests passing.**

### NestJS Backend API (`apps/api`)
- `src/config/env.validation.ts` — full Zod env validation.
- `src/common/crypto.util.ts` — scrypt password hashing, AES-256-GCM secret encryption/decryption, HMAC-SHA256 GitHub webhook verification.
- `src/common/pipes/zod-validation.pipe.ts` — reusable Zod pipe.
- `src/database/{database.module,database.service}.ts` — global PG pool + Drizzle + auto-migration on startup (non-fatal if DB unavailable).
- `src/auth/{auth.module,auth.controller,auth.service,jwt-auth.guard}.ts` — `POST /auth/register`, `POST /auth/login`, `GET /auth/me`.
- `src/settings/{settings.module,settings.controller,settings.service}.ts` — `GET/PUT /settings/providers` (never returns plaintext keys).
- `src/repositories/{repositories.module,repositories.controller,repositories.service}.ts` — CRUD, import, reindex, webhook trigger, job status, SSE progress stream (`/repositories/:id/jobs/:jobId/stream`). Supports BullMQ + automatic inline fallback.
- `src/code-intelligence/{code-intelligence.module,code-intelligence.controller,code-intelligence.service}.ts` — `/files`, `/file`, `/symbols`, `/graph`, `/nodes/:nodeId`, `/search`. *(Contains 1 typo to fix: `.splitlines ? [] :` on line ~422 of `code-intelligence.service.ts`.)*
- `src/conversations/{conversations.module,conversations.controller,conversations.service}.ts` — `/conversations`, `/conversations/:convId`, SSE proxy `POST /chat/stream`.
- `src/impact/{impact.module,impact.controller,impact.service}.ts` — `GET/POST /repositories/:id/impact` (Git diff → modified symbols → reverse BFS blast radius distinguishing confirmed vs potential impacts + edge diff count).
- `src/github/{github.module,github-webhook.controller}.ts` — `POST /webhooks/github` with HMAC-SHA256 signature verification.
- `src/health/{health.module,health.service}.ts` — live dependency checks (DB, Redis, AI service, Code Engine mode).
- `src/app.module.ts` & `src/main.ts` — wired with `helmet`, `ThrottlerGuard`, `rawBody: true`, CORS, global `ValidationPipe`, `HttpExceptionFilter`, `LoggingInterceptor`, Swagger Bearer auth.

### Frontend (`apps/web`)
- `package.json` updated with `@monaco-editor/react`, `cytoscape`, `cytoscape-dagre`, `@types/cytoscape`, `react-markdown`, `remark-gfm`, `@reposneaker/shared-types`.
- **UI pages still at Phase 0 placeholder state** — ready to be implemented in Milestone 7.
