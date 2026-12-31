# RepoSneaker Roadmap

- [x] **Phase 0 / Milestone 1 — Foundation:** Monorepo packages (`shared-types`, `contracts`, `database`, `code-engine-sdk`, `workers`), Drizzle ORM schema & 14-table SQL migrations (`pgvector`, `pg_trgm`, FTS, HNSW), CI workflow fixes.
- [x] **Milestone 2 — C++20 Multi-Language Engine:** Tree-sitter C, C++, Python, JavaScript, TypeScript, and TSX parsing; safe recursive scanning (`.gitignore`, symlink protection, sensitive file & binary filtering); normalized IR; CLI (`parse`, `index`, `graph`, `deps`, `version`, `--version`, `--help`).
- [x] **Milestone 3 — Cross-File Intelligence & Bindings:** Conservative import/include/symbol/inheritance resolution (`resolved`/`ambiguous`/`unresolved`), BFS/DFS traversal, syntax-aware chunking with overlap, N-API addon (`code_engine_napi.node`), PostgreSQL persistence.
- [x] **Milestone 4 — Retrieval & Graph RAG:** Configurable embedding providers with SHA-256 deduplication cache, `pgvector` cosine search, PostgreSQL FTS & `pg_trgm` symbol search, Reciprocal Rank Fusion (RRF), 1-hop graph expansion, cross-encoder/Cohere/deterministic reranking, token-budgeted context builder.
- [x] **Milestone 5 — LangGraph Agentic Investigation:** Stateful LangGraph workflow (`plan` → `primary_retrieval` → conditional `follow_up` → `synthesize`), 10 read-only commit-scoped tools, SSE streaming, prompt-injection fencing, citation grounding.
- [x] **Milestone 6 — Auth, GitHub Ingestion & Change Impact:** JWT/scrypt auth, AES-256-GCM encrypted provider settings, safe Git clone/fetch/diff, BullMQ worker + inline fallback, signed GitHub webhooks, commit-scoped diff-to-symbol impact analysis with confirmed vs potential paths.
- [x] **Milestone 7 — Product Interface & Deployment:** Full Next.js 15 dark-first UI (`/login`, `/register`, `/dashboard`, `/repositories`, `/repositories/[id]` with Cytoscape.js knowledge graph, Monaco source viewer, streaming AI chat, and change-impact analysis, `/settings`), production Dockerfiles, and `docker-compose.prod.yml`.

## Runtime Verification Pending External Infrastructure

- Live Docker Compose container startup (`docker` is not installed on the current Windows host).
- `pgvector` extension on local PostgreSQL 17 (or switching to `pgvector/pgvector:pg16` in Docker).
- Live LLM/embedding calls when external provider API keys are supplied in Settings or `.env`.
