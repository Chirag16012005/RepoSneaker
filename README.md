# RepoSneaker

**RepoSneaker** is a production-oriented codebase intelligence and change-impact analysis platform designed around a custom C++20 Tree-sitter engine, PostgreSQL hybrid retrieval, LangGraph-based multi-step investigation, and reproducible ML evaluation.

> **Current Status:** Phase 0 is complete. Phase 1 has a working C++ Tree-sitter parser, repository indexer, symbol table, and initial dependency graph CLI. Other languages, full C++ reference resolution, persistence, and ingestion remain future work.

## Architecture Snapshot

```text
apps/web (Next.js, port 3000)
   └── GET /api/v1/health ──▶ apps/api (NestJS, port 4000, Swagger /api/docs)
                                 ├── local CLI ──▶ services/code-engine (C++20 + Tree-sitter C++)
                                 ├── planned ──▶ services/ai-service (FastAPI, Python 3.12, port 8000)
                                 ├── planned ──▶ PostgreSQL 16 (pgvector, pg_trgm, FTS, graph tables)
                                 └── planned ──▶ Redis (BullMQ queues)
```

## Workspace Structure

- `apps/web/` — Next.js App Router frontend (dark-first with light theme toggle, live backend health indicator, workspace layout foundations).
- `apps/api/` — NestJS backend API (`GET /api/v1/health`, Zod env validation, structured request logging, global validation/error envelope, CORS, Swagger, graceful shutdown).
- `services/code-engine/` — C++20 Tree-sitter parser, repository scanner, symbol/dependency graph JSON, and CLI (`parse`, `index`, `graph`, `deps`).
- `services/ai-service/` — `uv`-managed Python 3.12 FastAPI service (`GET /health`, Pydantic settings, pytest, Ruff).
- `services/bindings/node-addon/`, `services/workers/` — Documented placeholders for future phases.
- `packages/` — Documented placeholders (`contracts`, `code-engine-sdk`, `database`, `shared-types`).
- `evaluation/` — Documented placeholders (`datasets`, `benchmarks`, `reports`).
- `infrastructure/` — PostgreSQL extension initialization SQL (`vector`, `pg_trgm`) and monitoring placeholder.
- `docs/` — Architecture overview, ADRs, API overview, and Windows setup guide.
- `.github/workflows/` — CI pipelines for TypeScript, Python, and C++ (no automatic deployment).

## Quick Start (Windows PowerShell)

### 1. Environment variables

```powershell
Copy-Item .env.example .env
# Edit .env and set POSTGRES_PASSWORD before starting Docker Compose.
```

### 2. Install Node dependencies

```powershell
pnpm install
```

### 3. Run services

```powershell
# Backend API (http://localhost:4000/api/v1/health, Swagger: http://localhost:4000/api/docs)
pnpm dev:api

# Frontend (http://localhost:3000)
pnpm dev:web

# Or run both together:
pnpm dev

# Python AI service (http://127.0.0.1:8000/health)
Set-Location services/ai-service
uv sync --python 3.12
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```

### 4. Build and run C++20 engine (Visual Studio 2026 / MSVC)

```powershell
cmake --preset windows-msvc-vs2026 -S services/code-engine
cmake --build services/code-engine/build/vs2026 --config Debug --target code_engine_cli
.\services\code-engine\build\vs2026\Debug\code_engine_cli.exe index .
```

### 5. Local PostgreSQL & Redis (requires Docker Desktop)

```powershell
docker compose up -d
docker compose ps
docker compose down
```

### 6. Quality checks

```powershell
pnpm run typecheck
pnpm run lint
pnpm run build
pnpm run test
pnpm --filter @reposneaker/api run test:e2e
```

## Documentation

- [Roadmap](ROADMAP.md)
- [Architecture Overview](docs/architecture/overview.md)
- [Windows Development Setup](docs/development-windows.md)
- [API Overview](docs/api/overview.md)
- [Architecture Decision Records](docs/decisions/README.md)
