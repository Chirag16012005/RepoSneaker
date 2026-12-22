# ADR-0001: pnpm Monorepo Workspace

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

RepoSneaker combines a Next.js frontend, NestJS backend, future shared TypeScript packages, a C++20 native library, and a Python AI service.

## Decision

Manage TypeScript/Node packages (`apps/*`, `packages/*`) in a single Git repository using `pnpm` workspaces (`pnpm@10.33.0`). Keep `services/code-engine` (CMake) and `services/ai-service` (`uv`) as self-contained non-Node subprojects inside the same monorepo.

## Consequences

- Single versioned history for API contracts, frontend, backend, C++ engine, and AI service.
- No nested Git repositories.
- Shared formatting and cross-platform root scripts without introducing heavy monorepo orchestration tools in Phase 0.
