# ADR-0003: PostgreSQL 16 for Hybrid Retrieval and Graph Storage

- **Status:** Accepted
- **Date:** 2026-12-22

## Context

RepoSneaker needs relational metadata, dense vector search, lexical full-text search, trigram symbol matching, and directed call/dependency graph storage.

## Decision

Standardize on PostgreSQL 16 with `pgvector`, `pg_trgm`, built-in Full Text Search, and adjacency-list graph tables (managed later via Drizzle ORM SQL migrations), paired with Redis for BullMQ queues. Do not introduce Neo4j or additional specialized databases without concrete benchmark evidence requiring them.

## Consequences

- Dramatically lower operational complexity for local development and cloud deployment.
- Atomic commit-scoped consistency across code chunks, embeddings, and dependency edges inside one transactional database.
- Easier authorization filtering across every retrieval modality in SQL.
