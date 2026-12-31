from __future__ import annotations

import logging
from dataclasses import dataclass
from typing import Any

import httpx

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)


@dataclass(frozen=True)
class EmbeddingProviderConfig:
    provider: str
    model: str
    base_url: str = ""
    api_key: str = ""
    dimensions: int = 1536
    batch_size: int = 32


def resolve_embedding_config(
    override: dict[str, Any] | None = None,
    settings: Settings | None = None,
) -> EmbeddingProviderConfig:
    s = settings or get_settings()
    override = override or {}
    provider = str(override.get("provider") or s.embedding_provider or "none")
    model = str(override.get("model") or s.embedding_model or "text-embedding-3-small")
    base_url = str(override.get("base_url") or s.embedding_base_url or "")
    api_key = str(override.get("api_key") or s.embedding_api_key or "")
    dimensions = int(override.get("dimensions") or s.embedding_dimensions or 1536)
    batch_size = int(override.get("batch_size") or s.embedding_batch_size or 32)
    return EmbeddingProviderConfig(
        provider=provider,
        model=model,
        base_url=base_url,
        api_key=api_key,
        dimensions=dimensions,
        batch_size=max(1, min(batch_size, 256)),
    )


_LOCAL_MODEL_CACHE: dict[str, Any] = {}


def _embed_openai(texts: list[str], cfg: EmbeddingProviderConfig) -> list[list[float]]:
    if not cfg.api_key and not cfg.base_url:
        raise RuntimeError(
            "OpenAI embedding provider requires EMBEDDING_API_KEY or EMBEDDING_BASE_URL"
        )
    base = (cfg.base_url or "https://api.openai.com/v1").rstrip("/")
    headers = {"Content-Type": "application/json"}
    if cfg.api_key:
        headers["Authorization"] = f"Bearer {cfg.api_key}"
    payload: dict[str, Any] = {"model": cfg.model, "input": texts}
    with httpx.Client(timeout=60.0) as client:
        resp = client.post(f"{base}/embeddings", headers=headers, json=payload)
        resp.raise_for_status()
        data = resp.json()["data"]
        data.sort(key=lambda item: item["index"])
        return [item["embedding"] for item in data]


def _embed_google(texts: list[str], cfg: EmbeddingProviderConfig) -> list[list[float]]:
    if not cfg.api_key:
        raise RuntimeError("Google embedding provider requires EMBEDDING_API_KEY")
    model_path = cfg.model if cfg.model.startswith("models/") else f"models/{cfg.model}"
    base = (cfg.base_url or "https://generativelanguage.googleapis.com/v1beta").rstrip("/")
    url = f"{base}/{model_path}:batchEmbedContents?key={cfg.api_key}"
    requests_body = [
        {"model": model_path, "content": {"parts": [{"text": text}]}} for text in texts
    ]
    with httpx.Client(timeout=60.0) as client:
        resp = client.post(url, json={"requests": requests_body})
        resp.raise_for_status()
        embeddings = resp.json()["embeddings"]
        return [item["values"] for item in embeddings]


def _embed_ollama(texts: list[str], cfg: EmbeddingProviderConfig) -> list[list[float]]:
    base = (cfg.base_url or "http://127.0.0.1:11434").rstrip("/")
    with httpx.Client(timeout=60.0) as client:
        resp = client.post(f"{base}/api/embed", json={"model": cfg.model, "input": texts})
        resp.raise_for_status()
        return resp.json()["embeddings"]


def _embed_sentence_transformers(
    texts: list[str], cfg: EmbeddingProviderConfig
) -> list[list[float]]:
    try:
        from sentence_transformers import SentenceTransformer
    except ImportError as exc:
        raise RuntimeError(
            "sentence-transformers is not installed. Run `uv sync --extra ml` inside services/ai-service."
        ) from exc

    model = _LOCAL_MODEL_CACHE.get(cfg.model)
    if model is None:
        model = SentenceTransformer(cfg.model)
        _LOCAL_MODEL_CACHE[cfg.model] = model
    vectors = model.encode(texts, normalize_embeddings=True, show_progress_bar=False)
    return [vec.tolist() for vec in vectors]


def generate_embeddings_batch(texts: list[str], cfg: EmbeddingProviderConfig) -> list[list[float]]:
    """Generate vector embeddings for a batch of texts using the configured provider."""
    if not texts:
        return []
    if cfg.provider == "none":
        raise RuntimeError("No embedding provider is configured")
    if cfg.provider == "openai":
        return _embed_openai(texts, cfg)
    if cfg.provider == "google":
        return _embed_google(texts, cfg)
    if cfg.provider == "ollama":
        return _embed_ollama(texts, cfg)
    if cfg.provider == "sentence-transformers":
        return _embed_sentence_transformers(texts, cfg)
    raise RuntimeError(f"Unsupported embedding provider: {cfg.provider}")


def embed_snapshot_chunks(
    conn: Any,
    repository_id: str,
    snapshot_id: str,
    cfg: EmbeddingProviderConfig,
) -> dict[str, Any]:
    """Embed all chunks for a snapshot with SHA-256 deduplication and embedding_cache reuse."""
    if cfg.provider == "none":
        return {
            "status": "skipped",
            "reason": "embedding_provider_unconfigured",
            "embedded": 0,
            "cached": 0,
            "total": 0,
        }

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT c.id::text AS chunk_id, c.content, c.content_sha256
            FROM code_chunks c
            LEFT JOIN chunk_embeddings ce
              ON ce.chunk_id = c.id AND ce.model_name = %s
            WHERE c.repository_id = %s::uuid
              AND c.snapshot_id = %s::uuid
              AND ce.chunk_id IS NULL
            ORDER BY c.file_path, c.chunk_index
            """,
            (cfg.model, repository_id, snapshot_id),
        )
        pending = cur.fetchall()

    if not pending:
        return {"status": "ok", "embedded": 0, "cached": 0, "total": 0, "model": cfg.model}

    unique_hashes = list({row["content_sha256"] for row in pending})
    cached_vectors: dict[str, tuple[int, list[float]]] = {}
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT content_sha256, dimensions, embedding::text AS vec_text
            FROM embedding_cache
            WHERE model_name = %s AND content_sha256 = ANY(%s)
            """,
            (cfg.model, unique_hashes),
        )
        for row in cur.fetchall():
            raw = row["vec_text"].strip("[]")
            vec = [float(x) for x in raw.split(",") if x]
            cached_vectors[row["content_sha256"]] = (int(row["dimensions"]), vec)

    # Compute missing unique content hashes in batches
    missing_by_hash: dict[str, str] = {}
    for row in pending:
        h = row["content_sha256"]
        if h not in cached_vectors and h not in missing_by_hash:
            missing_by_hash[h] = row["content"]

    missing_items = list(missing_by_hash.items())
    newly_embedded = 0
    for i in range(0, len(missing_items), cfg.batch_size):
        batch = missing_items[i : i + cfg.batch_size]
        texts = [item[1] for item in batch]
        vectors = generate_embeddings_batch(texts, cfg)
        for (content_hash, _), vec in zip(batch, vectors, strict=True):
            dim = len(vec)
            cached_vectors[content_hash] = (dim, vec)
            vec_literal = "[" + ",".join(f"{v:.8f}" for v in vec) + "]"
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO embedding_cache (content_sha256, model_name, dimensions, embedding)
                    VALUES (%s, %s, %s, %s::vector)
                    ON CONFLICT (content_sha256, model_name) DO NOTHING
                    """,
                    (content_hash, cfg.model, dim, vec_literal),
                )
            newly_embedded += 1

    # Persist chunk_embeddings referencing cached/computed vectors
    with conn.cursor() as cur:
        for row in pending:
            dim, vec = cached_vectors[row["content_sha256"]]
            vec_literal = "[" + ",".join(f"{v:.8f}" for v in vec) + "]"
            cur.execute(
                """
                INSERT INTO chunk_embeddings
                    (chunk_id, snapshot_id, repository_id, model_name, dimensions, embedding)
                VALUES (%s::uuid, %s::uuid, %s::uuid, %s, %s, %s::vector)
                ON CONFLICT (chunk_id) DO UPDATE
                SET model_name = EXCLUDED.model_name,
                    dimensions = EXCLUDED.dimensions,
                    embedding = EXCLUDED.embedding
                """,
                (row["chunk_id"], snapshot_id, repository_id, cfg.model, dim, vec_literal),
            )
    conn.commit()
    return {
        "status": "ok",
        "model": cfg.model,
        "embedded": newly_embedded,
        "cached": len(pending) - newly_embedded,
        "total": len(pending),
    }
