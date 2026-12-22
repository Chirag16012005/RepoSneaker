# API Module Boundaries (`apps/api`)

Only the **Health** module and shared HTTP infrastructure are implemented in Phase 0. Future modules are listed here with clear ownership boundaries to prevent premature boilerplate:

| Module | Status | Responsibilities |
| :--- | :--- | :--- |
| `health` | **Implemented (Phase 0)** | Service liveness metadata (`GET /api/v1/health`). Will expand to readiness checks for PostgreSQL, Redis, and the AI service. |
| `auth` | Planned | User authentication, session/JWT verification, authorization guards enforcing repository-level access control. |
| `organizations` | Planned | Workspace/organization membership, RBAC, and repository ownership scoping. |
| `repositories` | Planned | CRUD metadata for connected repositories, tracked branches, and indexed commit snapshots. |
| `ingestion` | Planned | Enqueueing and tracking BullMQ jobs for cloning, C++ Tree-sitter indexing, chunking, and embedding generation. |
| `code-intelligence` | Planned | Commit-scoped symbol lookup, file/AST browsing, and dependency/call-graph queries over PostgreSQL adjacency tables. |
| `conversations` | Planned | Repository Q&A threads, streaming SSE responses, and verifiable citation persistence. |
| `github` | Planned | GitHub App OAuth/webhooks, commit/diff fetching, and read-only repository access (never executing repo code). |
| `impact-analysis` | Planned | Git diff parsing orchestration, blast-radius graph traversal, and risk reporting. |
| `evaluation` | Planned | Exposing reproducible retrieval/benchmark run metadata and evaluation reports. |
