-- Initial PostgreSQL extensions required by RepoSneaker hybrid retrieval.
-- Executed automatically on first volume initialization by the postgres image.

CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;
