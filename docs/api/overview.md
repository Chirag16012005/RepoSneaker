# API Overview

## Backend API (`apps/api`)

- **Base URL (local):** `http://localhost:4000/api/v1`
- **OpenAPI / Swagger UI:** `http://localhost:4000/api/docs`
- **CORS:** Restricted to origins configured via `CORS_ORIGIN` (default: `http://localhost:3000`).

### Implemented Endpoints (Phase 0)

#### `GET /api/v1/health`

Returns service liveness metadata:

```json
{
  "status": "ok",
  "service": "reposneaker-api",
  "version": "0.1.0",
  "environment": "development",
  "timestamp": "2026-12-22T04:00:00.000Z",
  "uptimeSeconds": 12
}
```

### Error Envelope

All error responses use a consistent structure produced by `HttpExceptionFilter`:

```json
{
  "statusCode": 404,
  "error": "Not Found",
  "message": "Cannot GET /api/v1/example",
  "path": "/api/v1/example",
  "timestamp": "2026-12-22T04:00:00.000Z"
}
```

## Python AI Service (`services/ai-service`)

- **Base URL (local):** `http://127.0.0.1:8000`
- **OpenAPI UI:** `http://127.0.0.1:8000/docs`

### Implemented Endpoints (Phase 0)

#### `GET /health`

Returns service metadata (`status`, `service`, `version`, `environment`, `timestamp`).
