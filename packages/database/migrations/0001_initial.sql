CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS vector;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE TABLE IF NOT EXISTS users (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS users_email_idx ON users (email);

CREATE TABLE IF NOT EXISTS user_provider_settings (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  llm_provider TEXT NOT NULL DEFAULT 'none',
  llm_model TEXT NOT NULL DEFAULT '',
  llm_base_url TEXT NOT NULL DEFAULT '',
  encrypted_llm_api_key TEXT,
  embedding_provider TEXT NOT NULL DEFAULT 'none',
  embedding_model TEXT NOT NULL DEFAULT '',
  embedding_base_url TEXT NOT NULL DEFAULT '',
  encrypted_embedding_api_key TEXT,
  encrypted_github_token TEXT,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS user_provider_settings_user_idx ON user_provider_settings (user_id);

CREATE TABLE IF NOT EXISTS repositories (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  owner_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  github_url TEXT NOT NULL,
  full_name TEXT NOT NULL,
  default_branch TEXT NOT NULL DEFAULT 'main',
  is_private BOOLEAN NOT NULL DEFAULT FALSE,
  latest_commit_sha TEXT,
  latest_snapshot_id UUID,
  status TEXT NOT NULL DEFAULT 'pending',
  primary_language TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS repositories_owner_url_idx ON repositories (owner_id, github_url);
CREATE INDEX IF NOT EXISTS repositories_owner_idx ON repositories (owner_id);

CREATE TABLE IF NOT EXISTS repository_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  commit_sha TEXT NOT NULL,
  branch TEXT NOT NULL DEFAULT 'main',
  status TEXT NOT NULL DEFAULT 'queued',
  file_count INTEGER NOT NULL DEFAULT 0,
  symbol_count INTEGER NOT NULL DEFAULT 0,
  edge_count INTEGER NOT NULL DEFAULT 0,
  chunk_count INTEGER NOT NULL DEFAULT 0,
  languages JSONB NOT NULL DEFAULT '{}'::jsonb,
  error_message TEXT,
  indexed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS snapshots_repo_commit_idx ON repository_snapshots (repository_id, commit_sha);
CREATE INDEX IF NOT EXISTS snapshots_repo_idx ON repository_snapshots (repository_id);

CREATE TABLE IF NOT EXISTS indexing_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  snapshot_id UUID REFERENCES repository_snapshots(id) ON DELETE SET NULL,
  requested_by UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  commit_sha TEXT,
  branch TEXT NOT NULL DEFAULT 'main',
  stage TEXT NOT NULL DEFAULT 'queued',
  progress_percent INTEGER NOT NULL DEFAULT 0,
  total_files INTEGER NOT NULL DEFAULT 0,
  processed_files INTEGER NOT NULL DEFAULT 0,
  message TEXT NOT NULL DEFAULT 'Queued for indexing',
  incremental BOOLEAN NOT NULL DEFAULT FALSE,
  error_message TEXT,
  started_at TIMESTAMPTZ,
  finished_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS indexing_jobs_repo_idx ON indexing_jobs (repository_id, created_at DESC);

CREATE TABLE IF NOT EXISTS indexed_files (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  path TEXT NOT NULL,
  language TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  byte_size INTEGER NOT NULL,
  line_count INTEGER NOT NULL,
  has_parse_errors BOOLEAN NOT NULL DEFAULT FALSE,
  content TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS indexed_files_snapshot_path_idx ON indexed_files (snapshot_id, path);
CREATE INDEX IF NOT EXISTS indexed_files_repo_idx ON indexed_files (repository_id);

CREATE TABLE IF NOT EXISTS symbols (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  file_id UUID NOT NULL REFERENCES indexed_files(id) ON DELETE CASCADE,
  stable_id TEXT NOT NULL,
  file_path TEXT NOT NULL,
  name TEXT NOT NULL,
  qualified_name TEXT NOT NULL,
  scope TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  language TEXT NOT NULL,
  signature TEXT NOT NULL DEFAULT '',
  start_line INTEGER NOT NULL,
  start_column INTEGER NOT NULL,
  start_byte INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  end_column INTEGER NOT NULL,
  end_byte INTEGER NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS symbols_snapshot_stable_idx ON symbols (snapshot_id, stable_id);
CREATE INDEX IF NOT EXISTS symbols_snapshot_name_idx ON symbols (snapshot_id, name);
CREATE INDEX IF NOT EXISTS symbols_snapshot_file_idx ON symbols (snapshot_id, file_path);
CREATE INDEX IF NOT EXISTS symbols_name_trgm_idx ON symbols USING GIN (name gin_trgm_ops);
CREATE INDEX IF NOT EXISTS symbols_qname_trgm_idx ON symbols USING GIN (qualified_name gin_trgm_ops);

CREATE TABLE IF NOT EXISTS dependency_edges (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  from_node_id TEXT NOT NULL,
  from_kind TEXT NOT NULL,
  from_label TEXT NOT NULL,
  from_file TEXT NOT NULL,
  to_node_id TEXT NOT NULL,
  to_kind TEXT NOT NULL,
  to_label TEXT NOT NULL,
  to_file TEXT,
  edge_kind TEXT NOT NULL,
  status TEXT NOT NULL,
  reference_text TEXT NOT NULL DEFAULT '',
  line INTEGER
);
CREATE INDEX IF NOT EXISTS dependency_edges_from_idx ON dependency_edges (snapshot_id, from_node_id);
CREATE INDEX IF NOT EXISTS dependency_edges_to_idx ON dependency_edges (snapshot_id, to_node_id);
CREATE INDEX IF NOT EXISTS dependency_edges_kind_status_idx ON dependency_edges (snapshot_id, edge_kind, status);

CREATE TABLE IF NOT EXISTS code_chunks (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  snapshot_id UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  file_id UUID NOT NULL REFERENCES indexed_files(id) ON DELETE CASCADE,
  file_path TEXT NOT NULL,
  language TEXT NOT NULL,
  symbol_id TEXT,
  symbol_name TEXT,
  symbol_kind TEXT,
  chunk_index INTEGER NOT NULL,
  start_line INTEGER NOT NULL,
  end_line INTEGER NOT NULL,
  start_byte INTEGER NOT NULL,
  end_byte INTEGER NOT NULL,
  content TEXT NOT NULL,
  content_sha256 TEXT NOT NULL,
  token_estimate INTEGER NOT NULL,
  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('english', COALESCE(symbol_name, '')), 'A') ||
    setweight(to_tsvector('english', COALESCE(file_path, '')), 'B') ||
    setweight(to_tsvector('english', content), 'C')
  ) STORED
);
CREATE INDEX IF NOT EXISTS code_chunks_snapshot_file_idx ON code_chunks (snapshot_id, file_path);
CREATE INDEX IF NOT EXISTS code_chunks_sha_idx ON code_chunks (content_sha256);
CREATE INDEX IF NOT EXISTS code_chunks_fts_idx ON code_chunks USING GIN (search_vector);

CREATE TABLE IF NOT EXISTS embedding_cache (
  content_sha256 TEXT NOT NULL,
  model_name TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  embedding VECTOR NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (content_sha256, model_name)
);

CREATE TABLE IF NOT EXISTS chunk_embeddings (
  chunk_id UUID PRIMARY KEY REFERENCES code_chunks(id) ON DELETE CASCADE,
  snapshot_id UUID NOT NULL REFERENCES repository_snapshots(id) ON DELETE CASCADE,
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  model_name TEXT NOT NULL,
  dimensions INTEGER NOT NULL,
  embedding VECTOR NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS chunk_embeddings_snapshot_model_idx ON chunk_embeddings (snapshot_id, model_name);
CREATE INDEX IF NOT EXISTS chunk_embeddings_hnsw_384_idx ON chunk_embeddings USING hnsw ((embedding::vector(384)) vector_cosine_ops) WHERE dimensions = 384;
CREATE INDEX IF NOT EXISTS chunk_embeddings_hnsw_768_idx ON chunk_embeddings USING hnsw ((embedding::vector(768)) vector_cosine_ops) WHERE dimensions = 768;
CREATE INDEX IF NOT EXISTS chunk_embeddings_hnsw_1024_idx ON chunk_embeddings USING hnsw ((embedding::vector(1024)) vector_cosine_ops) WHERE dimensions = 1024;
CREATE INDEX IF NOT EXISTS chunk_embeddings_hnsw_1536_idx ON chunk_embeddings USING hnsw ((embedding::vector(1536)) vector_cosine_ops) WHERE dimensions = 1536;

CREATE TABLE IF NOT EXISTS conversations (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  snapshot_id UUID REFERENCES repository_snapshots(id) ON DELETE SET NULL,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS conversations_repo_user_idx ON conversations (repository_id, user_id);

CREATE TABLE IF NOT EXISTS messages (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id UUID NOT NULL REFERENCES conversations(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  content TEXT NOT NULL,
  citations JSONB NOT NULL DEFAULT '[]'::jsonb,
  investigation_steps JSONB NOT NULL DEFAULT '[]'::jsonb,
  graph_node_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  insufficient_evidence BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON messages (conversation_id, created_at);

CREATE TABLE IF NOT EXISTS impact_analyses (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  repository_id UUID NOT NULL REFERENCES repositories(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  base_ref TEXT NOT NULL,
  head_ref TEXT NOT NULL,
  base_commit_sha TEXT NOT NULL,
  head_commit_sha TEXT NOT NULL,
  summary JSONB NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS impact_analyses_repo_idx ON impact_analyses (repository_id, created_at DESC);
