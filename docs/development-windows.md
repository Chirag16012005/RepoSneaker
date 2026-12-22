# Windows Development Setup

This guide covers native Windows PowerShell setup without assuming Bash or WSL.

## Prerequisites

- **Node.js:** `22.x`
- **pnpm:** `10.x` (pinned to `pnpm@10.33.0` via `packageManager`)
- **Git:** `2.49+`
- **CMake:** `3.24+` (verified with `4.2.3`)
- **Visual Studio 2026 Community** with *Desktop development with C++* (MSVC `19.52+` / Windows SDK). Do **not** use legacy MinGW GCC 6.3.
- **uv:** Used to manage Python `3.12` cleanly for `services/ai-service` (separate from system Python `3.14`).
- **Docker Desktop:** Required to run PostgreSQL 16 (`pgvector`) and Redis locally.

## Installing `uv`

Official PowerShell installer:

```powershell
powershell -ExecutionPolicy ByPass -c "irm https://astral.sh/uv/install.ps1 | iex"
```

If corporate proxies or TLS certificate mismatches block `astral.sh`, install from PyPI instead:

```powershell
python -m pip install --user uv
```

## Running the Monorepo

```powershell
# Copy env template
Copy-Item .env.example .env

# Install workspace packages
pnpm install

# Start backend + frontend together
pnpm dev
```

## Building the C++20 Code Engine

```powershell
cmake --preset windows-msvc-vs2026 -S services/code-engine
cmake --build services/code-engine/build/vs2026 --config Debug
ctest --test-dir services/code-engine/build/vs2026 -C Debug --output-on-failure
.\services\code-engine\build\vs2026\Debug\code_engine_cli.exe
```

## Running the Python AI Service

```powershell
Set-Location services/ai-service
uv sync --python 3.12
uv run pytest
uv run ruff check .
uv run uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload
```
