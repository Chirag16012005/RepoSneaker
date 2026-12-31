from __future__ import annotations

import logging
from typing import Any

import httpx

from app.config import get_settings
from app.retrieval.hybrid import RetrievedChunk

logger = logging.getLogger(__name__)
_CROSS_ENCODER_CACHE: dict[str, Any] = {}


def rerank_chunks(
    query: str,
    chunks: list[RetrievedChunk],
    top_k: int = 12,
    provider_override: str | None = None,
    model_override: str | None = None,
) -> tuple[list[RetrievedChunk], str]:
    """Rerank retrieved chunks using CrossEncoder, Cohere Rerank API, or structural tie-breaking."""
    if not chunks:
        return [], "empty"

    settings = get_settings()
    provider = provider_override or settings.reranker_provider
    model = model_override or settings.reranker_model

    if provider == "cross-encoder" and model:
        try:
            from sentence_transformers import CrossEncoder

            ce = _CROSS_ENCODER_CACHE.get(model)
            if ce is None:
                ce = CrossEncoder(model)
                _CROSS_ENCODER_CACHE[model] = ce
            pairs = [
                (query, f"{c.file_path} {c.symbol_name or ''}\n{c.content[:1500]}") for c in chunks
            ]
            scores = ce.predict(pairs)
            for chunk, score in zip(chunks, scores, strict=True):
                chunk.rerank_score = float(score)
            chunks.sort(key=lambda c: c.rerank_score, reverse=True)
            return chunks[:top_k], f"cross-encoder:{model}"
        except Exception as exc:
            logger.warning("CrossEncoder reranking fallback due to error: %s", exc)

    if provider == "cohere" and settings.reranker_api_key:
        try:
            docs = [f"{c.file_path}\n{c.content[:2000]}" for c in chunks]
            with httpx.Client(timeout=30.0) as client:
                resp = client.post(
                    "https://api.cohere.com/v2/rerank",
                    headers={
                        "Authorization": f"Bearer {settings.reranker_api_key}",
                        "Content-Type": "application/json",
                    },
                    json={
                        "model": model or "rerank-v3.5",
                        "query": query,
                        "documents": docs,
                        "top_n": min(top_k, len(docs)),
                    },
                )
                resp.raise_for_status()
                results = resp.json().get("results", [])
                reranked: list[RetrievedChunk] = []
                for item in results:
                    ch = chunks[int(item["index"])]
                    ch.rerank_score = float(item["relevance_score"])
                    reranked.append(ch)
                return reranked, f"cohere:{model or 'rerank-v3.5'}"
        except Exception as exc:
            logger.warning("Cohere rerank fallback due to error: %s", exc)

    # Deterministic structural scoring when neural reranker is not configured
    query_terms = {t.lower() for t in query.split() if len(t) >= 3}
    for ch in chunks:
        bonus = 0.0
        if ch.symbol_name and ch.symbol_name.lower() in query_terms:
            bonus += 0.05
        if len(ch.sources) > 1:
            bonus += 0.015 * (len(ch.sources) - 1)
        ch.rerank_score = ch.rrf_score + bonus

    chunks.sort(key=lambda c: c.rerank_score, reverse=True)
    return chunks[:top_k], "deterministic-rrf"
