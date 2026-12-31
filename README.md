# RepoSneaker

**RepoSneaker** is a full-stack, production-oriented AI codebase intelligence and change-impact analysis platform powered by a custom C++20 Tree-sitter engine, native Node.js N-API bindings, PostgreSQL hybrid retrieval (`pgvector` + FTS + `pg_trgm`), LangGraph multi-step investigation, and an interactive Cytoscape.js knowledge graph explorer.

## Architecture

```text
apps/web (Next.js 15, React 19, Tailwind, Monaco, Cytoscape.js, port 3000)
   └── REST + SSE (JWT) ──▶ apps/api (NestJS 11, port 4000, Swagger /api/docs)
                              ├── @reposneaker/shared-types & @reposneaker/contracts
                              ├── @reposneaker/database (Drizzle ORM + 14-table SQL migrations)
                              ├── @reposneaker/code-engine-sdk (N-API primary, CLI fallback)
                              │     └── services/code-engine (C++20: C, C++, Python, JS, TS, TSX)
                              ├── @reposneaker/workers (Safe git clone/diff + BullMQ / inline)
                              └── HTTP + SSE ──▶ services/ai-service (FastAPI + LangGraph, port 8001)
```

## Quick Start (Windows PowerShell)

```powershell
# 1. Copy environment template (configure DATABASE_URL, JWT_SECRET, SETTINGS_ENCRYPTION_KEY)
Copy-Item .env.example .env

# 2. Install workspace dependencies
pnpm install

# 3. Build TypeScript packages & API
pnpm --filter @reposneaker/shared-types --filter @reposneaker/contracts --filter @reposneaker/database --filter @reposneaker/code-engine-sdk --filter @reposneaker/workers --filter @reposneaker/api run build

# 4. Run API (port 4000), Web (port 3000), and BullMQ worker concurrently
pnpm dev

# Or run individually:
# pnpm dev:api
# pnpm dev:web
# pnpm dev:worker

# 5. Run Python AI service (port 8001 recommended on Windows if Postgres occupies 8000)
$uv = "C:\Users\lenov\AppData\Roaming\Python\Python314\Scripts\uv.exe"
& $uv run --directory services/ai-service uvicorn app.main:app --host 127.0.0.1 --port 8001 --reload
```

## Production Deployment (Docker Compose)

```powershell
Copy-Item .env.example .env
# Set strong POSTGRES_PASSWORD, JWT_SECRET, and SETTINGS_ENCRYPTION_KEY in .env
docker compose -f docker-compose.prod.yml up --build -d
```

## Verification Commands

```powershell
# C++20 Engine
cmake --build services/code-engine/build/vs2026 --config Debug
ctest --test-dir services/code-engine/build/vs2026 -C Debug --output-on-failure

# Native N-API Addon
pnpm --filter @reposneaker/code-engine-native run build

# Python AI Service
& $uv run --directory services/ai-service ruff check .
& $uv run --directory services/ai-service pytest

# Frontend build & typecheck
pnpm --filter @reposneaker/web run typecheck
pnpm --filter @reposneaker/web run build
```

## Required External Credentials (Optional / Feature-Scoped)

- **LLM Provider (`LLM_PROVIDER`, `LLM_API_KEY`, `LLM_MODEL`):** Required only for natural-language synthesis (OpenAI, Anthropic, Google Gemini, or local Ollama). Without it, RepoSneaker still returns deterministic structural/graph findings and exact source citations.
- **Embedding Provider (`EMBEDDING_PROVIDER`, `EMBEDDING_API_KEY`, `EMBEDDING_MODEL`):** Required for `pgvector` semantic similarity search. Without it, retrieval uses PostgreSQL FTS + `pg_trgm` symbol search + 1-hop graph expansion.
- **GitHub Token (`GITHUB_DEFAULT_TOKEN` or per-user Settings):** Required only for private repositories.
- **GitHub Webhook Secret (`GITHUB_WEBHOOK_SECRET`):** Required only for signed `/api/v1/webhooks/github` push events.
