# AI Service (`services/ai-service`)

`uv`-managed Python 3.12 FastAPI service.

## Phase 0 Scope

- FastAPI app on port `8000` with `GET /health`.
- Pydantic settings (`AI_SERVICE_*`).
- `pytest` health test and `ruff` linting config.
- No heavyweight ML dependencies, embedding models, or LLM API keys installed yet.

## Planned Modules

- `app/retrieval/` — Hybrid search orchestration (vector, FTS, symbol, graph) and Reciprocal Rank Fusion.
- `app/embeddings/` — Configurable embedding providers (Sentence Transformers or API-backed).
- `app/reranking/` — Cross-encoder reranking pipelines.
- `app/agents/` — LangGraph multi-step code investigation workflows.
- `app/graph/` — Graph expansion and commit-scoped context builders.
- `app/evaluation/` — Reproducible retrieval and citation-grounding evaluation runners.
