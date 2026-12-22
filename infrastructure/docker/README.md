# Docker Infrastructure (`infrastructure/docker`)

Contains local development container initialization assets referenced by the root `docker-compose.yml`.

## Included Assets

- `postgres/001_init_extensions.sql` — Enables `vector` (`pgvector`) and `pg_trgm` on initial database creation.

## Local Lifecycle Commands (PowerShell)

```powershell
# 1. Create a local .env from .env.example and set POSTGRES_PASSWORD
Copy-Item .env.example .env

# 2. Start PostgreSQL 16 (pgvector) and Redis bound to 127.0.0.1
docker compose up -d

# 3. Verify container health
docker compose ps

# 4. Stop services (preserves named volumes)
docker compose down
```

Note: Docker Desktop is not yet installed in the current environment, so runtime container verification is pending.
