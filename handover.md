# RepoSneaker — Agent Handover Guide

> **Last updated:** 2026-12-28  
> **Repository root:** `c:\Users\lenov\OneDrive\Desktop\RepoSneaker`  
> **Purpose:** Enable a new AI agent / account to resume RepoSneaker development immediately with complete, accurate context and zero wasted discovery.

---

## 1. Current Status Summary

| Milestone | Status | Notes |
| :--- | :--- | :--- |
| **Phase 0 / Foundation** | **Done** | Monorepo, `.env.example`, `.editorconfig`, `.gitignore`, CI workflows, initial ADRs & docs. |
| **CI CLI Failure Fix** | **Done** | Fixed `code_engine_cli` missing args in `.github/workflows/ci-cpp.yml` and added `--version`, `-v`, `--help`, `-h`, and strict flag parsing in `services/code-engine/src/cli/main.cpp`. |
| **Milestone 1 — Monorepo Packages & DB Schema** | **Done (code written, needs `pnpm build`/`typecheck` run)** | Created `@reposneaker/shared-types`, `@reposneaker/contracts`, `@reposneaker/database` (Drizzle schema + `0001_initial.sql` migration with `pgvector`, `pg_trgm`, FTS `tsvector`, HNSW partial indexes). |
| **Milestone 2 — C++20 Multi-Language Tree-sitter Engine** | **Done & Verified** | Built with MSVC (VS 2026). Supports **C, C++, Python, JavaScript, TypeScript, TSX**. `ctest` passed `1/1` (`code_engine_suite`). |
| **Milestone 3 — Cross-file Graphs, Chunking, N-API, Persistence** | **Done (needs build check for SDK/workers/API)** | C++ cross-file resolver, callgraph (BFS/DFS, `resolved`/`ambiguous`/`unresolved`), inheritance edges, syntax-aware chunking with overlap. Native N-API addon (`code_engine_napi.node`) **compiled cleanly in Release mode**. `@reposneaker/code-engine-sdk` and `@reposneaker/workers` written. |
| **Milestone 4 — Embeddings, pgvector, Hybrid RRF, Graph RAG** | **Done & Verified (unit tests)** | `services/ai-service`: embedding providers (`openai`, `google`, `ollama`, `sentence-transformers`), SHA-256 `embedding_cache`, `pgvector` cosine search, PostgreSQL FTS + `pg_trgm` symbol search, RRF fusion, 1-hop graph expansion, cross-encoder/Cohere/deterministic reranker, token-budgeted context builder with `<untrusted_repository_code>` fences. `ruff` + `pytest` passed (`4/4`). |
| **Milestone 5 — LangGraph Investigation Agent** | **Done & Verified (unit tests)** | `app/agents/{llm,tools,investigator}.py` with stateful LangGraph workflow (`plan` → `primary_retrieval` → conditional `follow_up` → `synthesize`), SSE streaming endpoint `/investigate/stream`, commit-scoped read-only tools. |
| **Milestone 6 — Auth, GitHub Ingestion, Workers, Change Impact** | **Backend Code Written (NOT yet compiled/tested)** | `apps/api/src/{database,auth,settings,repositories,code-intelligence,conversations,impact,github,health}` and `services/workers/src/{git-safety,indexing-pipeline,main}.ts` are written. `apps/api/src/app.module.ts` and `main.ts` are wired with `helmet`, `ThrottlerGuard`, `rawBody: true`, Swagger Bearer auth. **Not yet compiled or smoke-tested.** |
| **Milestone 7 — Full Next.js Product UI & Production Deployment** | **NOT Started** | `apps/web/package.json` already has `@monaco-editor/react`, `cytoscape`, `cytoscape-dagre`, `react-markdown`, `remark-gfm`, `@reposneaker/shared-types` installed, **but the new UI pages and production Dockerfiles/Compose are NOT written yet.** Current `apps/web` still has the Phase 0 placeholder pages. |

---

## 2. Immediate Next Steps (Exact Order to Resume)

### Step A — Fix known typo & compile all TypeScript packages
1. **Known bug to fix immediately:**  
   In `apps/api/src/code-intelligence/code-intelligence.service.ts` inside `getNodeDetails(...)`:
   ```ts
   // Current (invalid TS on string):
   const lines = fileRes.rows[0].content.splitlines ? [] : fileRes.rows[0].content.split(/\r?\n/);
   // Fix to:
   const lines = fileRes.rows[0].content.split(/\r?\n/);
   ```
2. Run workspace build & typecheck from repo root:
   ```powershell
   pnpm run build
   pnpm run typecheck
   pnpm run lint
   ```
   Fix any TypeScript strict/import/type errors across:
   - `packages/shared-types`
   - `packages/contracts`
   - `packages/database`
   - `packages/code-engine-sdk`
   - `services/workers`
   - `apps/api`
   - `apps/web`
3. Update `apps/api/src/health/health.service.spec.ts` and `apps/api/test/health.e2e-spec.ts` if needed (since `HealthService` now takes `DatabaseService` and `RepositoriesService`).

### Step B — Build Milestone 7 Frontend (`apps/web`)
Dependencies are **already installed** via `pnpm install`:
- `@monaco-editor/react`
- `cytoscape`, `cytoscape-dagre`, `@types/cytoscape`
- `react-markdown`, `remark-gfm`
- `@reposneaker/shared-types`
- `@tanstack/react-query`, `lucide-react`, Tailwind CSS

Implement the full dark-first Next.js UI connected to the real NestJS API (`http://localhost:4000/api/v1`) with JWT auth stored cleanly (e.g., Auth context + localStorage token + `Authorization: Bearer ...` header):
1. **Auth pages:** `/login`, `/register`.
2. **API client helper:** `apps/web/src/lib/api.ts` (typed fetch wrapper + SSE streaming helper for `/repositories/:id/jobs/:jobId/stream` and `/repositories/:id/chat/stream`).
3. **Repository Dashboard:** `/dashboard` (list user's real repos, stats, API/DB/Redis/AI/CodeEngine health).
4. **Repository Import & Progress:** `/repositories` (submit real GitHub URL, branch/commit/private/exclusions, live SSE indexing progress bar).
5. **Repository Workspace:** `/repositories/[id]` with tabs/views:
   - Overview (commit SHA, snapshot selector, language breakdown, symbol/edge counts, re-index button).
   - **Interactive Knowledge Graph Explorer** (using `cytoscape` + `cytoscape-dagre`): file-level & symbol-level toggle, directed labeled edges, distinct node styles (`file`, `function`, `method`, `class`, `struct`, `interface`, `namespace`), zoom/pan/fit, search, clickable node/edge details with source preview, incoming/outgoing callers/callees, depth control (1–5), language/edgeKind/status filters, layout switcher (`dagre`, `cose`, `breadthfirst`, `concentric`, `grid`), change-impact node highlighting.
   - **Source-Code Explorer** (using `@monaco-editor/react`): file tree, read-only editor, jump to line/symbol, symbol outline.
   - **AI Repository Chat**: conversation history, streaming SSE Markdown (`react-markdown` + `remark-gfm`), investigation step log, clickable `[filePath:start-end]` citations that open the source preview or jump to graph node, suggested questions, clear insufficient-evidence state.
   - **Change-Impact Analysis**: select `baseRef` / `headRef`, run `POST /repositories/:id/impact`, display changed files, directly modified symbols, confirmed vs potential impacted symbols/files with dependency paths, edge diff count, and button to highlight impacted nodes in the Graph Explorer.
6. **Settings:** `/settings` (LLM provider/model/baseUrl/apiKey, embedding provider/model/baseUrl/apiKey, GitHub token — all encrypted at rest by `apps/api`).

### Step C — Production Deployment & Final Docs
1. Add Dockerfiles:
   - `apps/web/Dockerfile`
   - `apps/api/Dockerfile`
   - `services/ai-service/Dockerfile`
2. Update `docker-compose.yml` (or add `docker-compose.prod.yml`) with full stack orchestration (postgres+pgvector, redis, ai-service, api, worker, web) while keeping `postgres` and `redis` local dev setup working.
3. Update `README.md` and `ROADMAP.md` with exact verified status.
4. Run final verification across all workspaces + C++ + Python.

---

## 3. Environment Details & Known Quirks (Windows)

- **OS / Shell:** Native Windows, PowerShell 5.1 (do NOT use `&&` or `||` chaining; use `;` and `$LASTEXITCODE`).
- **Node.js:** `v22.21.0`
- **pnpm:** `10.33.0`
- **CMake:** `4.2.3`
- **Compiler:** Visual Studio 2026 Community (`C:\Program Files\Microsoft Visual Studio\18\Community`), MSVC `19.52.37032.0`, Windows SDK `10.0.28000.0`. Generator: `Visual Studio 18 2026`, `-A x64`. **Do NOT use MinGW GCC 6.3.**
- **`uv`:** Installed at `C:\Users\lenov\AppData\Roaming\Python\Python314\Scripts\uv.exe` (not always on default PATH).
- **Python:** `3.12.0` (used by `uv` for `services/ai-service`). System Python is `3.14.0`.
- **Docker:** **NOT installed** on this machine.
- **Redis:** **NOT installed** on this machine. Use `QUEUE_DRIVER=inline` in `.env` for local dev without Redis (already supported by `RepositoriesService`).
- **PostgreSQL:** PostgreSQL `17` **is installed and running** as Windows service `postgresql-x64-17`, and **currently listens on `0.0.0.0:8000` / `[::]:8000` (PID 6304)**!
  - Because Postgres occupies port `8000`, **run `services/ai-service` on port `8001`** (`AI_SERVICE_PORT=8001`, `AI_SERVICE_URL=http://127.0.0.1:8001`).
  - `pgvector` extension was **not** found in `C:\Program Files\PostgreSQL\17\share\extension\vector*`. For full `pgvector` support, Docker Desktop (`pgvector/pgvector:pg16`) or installing `pgvector` for Postgres 17 is needed.
- **External API keys:** None are set in environment (`OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GEMINI_API_KEY`, `GOOGLE_API_KEY`, `GITHUB_TOKEN` are all `False`).
- **Git state:** Uncommitted changes across Milestones 1–6 (previous commit was `818d67c Add Tree-sitter repository indexing and dependency graphs`). Also note `package-lock.json` is open/present — this repo uses **`pnpm`**, not npm.

---

## 4. Verified Artifacts & Commands

| Target | Verified Status | Command |
| :--- | :--- | :--- |
| C++20 Engine (`code_engine`, `code_engine_cli`, `code_engine_tests`) | **PASS** (`1/1` CTest) | `cmake --build services/code-engine/build/vs2026 --config Debug; ctest --test-dir services/code-engine/build/vs2026 -C Debug --output-on-failure` |
| Native N-API Addon (`code_engine_napi.node`) | **PASS** (Release built) | `pnpm --filter @reposneaker/code-engine-native run build` |
| Python AI Service (`ruff` + `pytest`) | **PASS** (`4/4` tests) | `& "C:\Users\lenov\AppData\Roaming\Python\Python314\Scripts\uv.exe" run --directory services/ai-service pytest` |
| Workspace `pnpm install` | **PASS** (all 9 projects) | `pnpm install` |
| Workspace `pnpm run build` / `typecheck` / `lint` | **Pending** (fix `splitlines` typo first) | `pnpm run build; pnpm run typecheck; pnpm run lint` |
