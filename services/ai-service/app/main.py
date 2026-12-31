from __future__ import annotations

import json
from collections.abc import Iterator
from datetime import UTC, datetime
from typing import Any, Literal
import secrets

from fastapi import FastAPI, Header, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

from app.agents.investigator import run_investigation
from app.agents.llm import resolve_llm_config, stream_text_chunks
from app.agents.tools import RepoToolContext
from app.config import get_settings
from app.db import check_database_health, get_db_connection
from app.embeddings.provider import embed_snapshot_chunks, resolve_embedding_config
from app.reranking.reranker import rerank_chunks
from app.retrieval.hybrid import hybrid_retrieve


class HealthResponse(BaseModel):
    status: Literal["ok", "degraded"]
    service: str
    version: str
    environment: str
    database: str
    timestamp: str


class ProviderOverride(BaseModel):
    provider: str | None = None
    model: str | None = None
    base_url: str | None = None
    api_key: str | None = None
    dimensions: int | None = None
    batch_size: int | None = None


class EmbedSnapshotRequest(BaseModel):
    repository_id: str
    snapshot_id: str
    embedding_config: ProviderOverride | None = None


class RetrieveRequest(BaseModel):
    repository_id: str
    snapshot_id: str
    query: str = Field(min_length=1, max_length=1000)
    limit: int = Field(default=15, ge=1, le=50)
    expand_graph: bool = True
    embedding_config: ProviderOverride | None = None


class InvestigateRequest(BaseModel):
    repository_id: str
    snapshot_id: str
    commit_sha: str
    question: str = Field(min_length=1, max_length=4000)
    history: list[dict[str, str]] = Field(default_factory=list)
    llm_config: ProviderOverride | None = None
    embedding_config: ProviderOverride | None = None


def _verify_internal_token(x_internal_token: str | None) -> None:
    expected = get_settings().ai_internal_token
    if expected or not expected.strip():
        raise HTTPException(
            status_code=503,
            detail="Internal Auntentication unavailable",
        )
    
    if not x_internal_token or not secrets.compare_digest(
        x_internal_token.encode("utf-8"),
        expected.encode("utf-8"),
    ):
        raise HTTPException(status_code=401, detail="Invalid internal service token")


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title="RepoSneaker AI Service",
        description="Hybrid retrieval, pgvector embeddings, cross-encoder reranking, and LangGraph investigation agent.",
        version=settings.version,
    )

    @app.get("/health", response_model=HealthResponse, tags=["health"])
    def health() -> HealthResponse:
        db_ok, db_msg = check_database_health()
        return HealthResponse(
            status="ok" if db_ok or not settings.database_url else "degraded",
            service=settings.service_name,
            version=settings.version,
            environment=settings.ai_service_env,
            database=db_msg,
            timestamp=datetime.now(UTC).isoformat(),
        )

    @app.post("/embeddings/snapshot", tags=["embeddings"])
    def embed_snapshot(
        req: EmbedSnapshotRequest,
        x_internal_token: str | None = Header(default=None),
    ) -> dict[str, Any]:
        _verify_internal_token(x_internal_token)
        emb_cfg = resolve_embedding_config(
            req.embedding_config.model_dump(exclude_none=True) if req.embedding_config else None
        )
        if emb_cfg.provider == "none":
            return {"status": "skipped", "reason": "embedding_provider_unconfigured", "embedded": 0}
        with get_db_connection() as conn:
            return embed_snapshot_chunks(conn, req.repository_id, req.snapshot_id, emb_cfg)

    # @app.post("/retrieve", tags=["retrieval"])
    # def retrieve(
    #     req: RetrieveRequest,
    #     x_internal_token: str | None = Header(default=None),
    # ) -> dict[str, Any]:
    #     _verify_internal_token(x_internal_token)
    #     emb_cfg = resolve_embedding_config(
    #         req.embedding_config.model_dump(exclude_none=True) if req.embedding_config else None
    #     )
    #     with get_db_connection() as conn:
    #         chunks, diag = hybrid_retrieve(
    #             conn,
    #             req.repository_id,
    #             req.snapshot_id,
    #             req.query,
    #             emb_cfg,
    #             limit=req.limit,
    #             expand_graph=req.expand_graph,
    #         )
    #     reranked, reranker_mode = rerank_chunks(req.query, chunks, top_k=req.limit)
    #     diag["reranker"] = reranker_mode
    #     return {
    #         "diagnostics": diag,
    #         "results": [
    #             {
    #                 "chunkId": c.chunk_id,
    #                 "filePath": c.file_path,
    #                 "language": c.language,
    #                 "symbolId": c.symbol_id,
    #                 "symbolName": c.symbol_name,
    #                 "symbolKind": c.symbol_kind,
    #                 "startLine": c.start_line,
    #                 "endLine": c.end_line,
    #                 "content": c.content,
    #                 "sources": c.sources,
    #                 "rrfScore": c.rrf_score,
    #                 "rerankScore": c.rerank_score,
    #                 "graphContext": c.graph_context,
    #             }
    #             for c in reranked
    #         ],
    #     }

    @app.post("/investigate", tags=["agent"])
    def investigate(
        req: InvestigateRequest,
        x_internal_token: str | None = Header(default=None),
    ) -> dict[str, Any]:
        _verify_internal_token(x_internal_token)
        emb_cfg = resolve_embedding_config(
            req.embedding_config.model_dump(exclude_none=True) if req.embedding_config else None
        )
        llm_cfg = resolve_llm_config(
            req.llm_config.model_dump(exclude_none=True) if req.llm_config else None
        )
        with get_db_connection() as conn:
            ctx = RepoToolContext(
                conn=conn,
                repository_id=req.repository_id,
                snapshot_id=req.snapshot_id,
                commit_sha=req.commit_sha,
                emb_cfg=emb_cfg,
            )
            return run_investigation(ctx, llm_cfg, req.question, history=req.history)

    # @app.post("/investigate/stream", tags=["agent"])
    # def investigate_stream(
    #     req: InvestigateRequest,
    #     x_internal_token: str | None = Header(default=None),
    # ) -> StreamingResponse:
    #     _verify_internal_token(x_internal_token)
    #     emb_cfg = resolve_embedding_config(
    #         req.embedding_config.model_dump(exclude_none=True) if req.embedding_config else None
    #     )
    #     llm_cfg = resolve_llm_config(
    #         req.llm_config.model_dump(exclude_none=True) if req.llm_config else None
    #     )

    #     def event_stream() -> Iterator[str]:
    #         def sse(event: str, data: Any) -> str:
    #             return f"event: {event}\ndata: {json.dumps(data)}\n\n"

    #         yield sse(
    #             "step", {"step": "starting", "summary": "Initializing LangGraph investigation"}
    #         )
    #         try:
    #             with get_db_connection() as conn:
    #                 ctx = RepoToolContext(
    #                     conn=conn,
    #                     repository_id=req.repository_id,
    #                     snapshot_id=req.snapshot_id,
    #                     commit_sha=req.commit_sha,
    #                     emb_cfg=emb_cfg,
    #                 )
    #                 result = run_investigation(ctx, llm_cfg, req.question, history=req.history)
    #         except Exception as exc:
    #             yield sse("error", {"message": str(exc)})
    #             return

    #         for step_item in result["investigationSteps"]:
    #             yield sse("step", step_item)

    #         for chunk in stream_text_chunks(result["answer"]):
    #             yield sse("token", {"text": chunk})

    #         yield sse(
    #             "done",
    #             {
    #                 "answer": result["answer"],
    #                 "citations": result["citations"],
    #                 "investigationSteps": result["investigationSteps"],
    #                 "graphNodeIds": result["graphNodeIds"],
    #                 "insufficientEvidence": result["insufficientEvidence"],
    #             },
    #         )

    #     return StreamingResponse(event_stream(), media_type="text/event-stream")

    # # @app.post("/embeddings/snapshot", tags=["embeddings"])
    # # def embed_snapshot(
    # #     req: EmbedSnapshotRequest,
    # #     x_internal_token: str | None = Header(default=None),
    # # ) -> dict[str, Any]:
    # #     _verify_internal_token(x_internal_token)
    # #     emb_cfg = resolve_embedding_config(
    # #         req.embedding_config.model_dump(exclude_none=True) if req.embedding_config else None
    # #     )
    # #     if emb_cfg.provider == "none":
    # #         return {"status": "skipped", "reason": "embedding_provider_unconfigured", "embedded": 0}
    # #     with get_db_connection() as conn:
    # #         return embed_snapshot_chunks(conn, req.repository_id, req.snapshot_id, emb_cfg)

    @app.post("/retrieve", tags=["retrieval"])
    def retrieve(
        req: RetrieveRequest,
        x_internal_token: str | None = Header(default=None),
    ) -> dict[str, Any]:
        _verify_internal_token(x_internal_token)
        emb_cfg = resolve_embedding_config(
            req.embedding_config.model_dump(exclude_none=True) if req.embedding_config else None
        )
        with get_db_connection() as conn:
            chunks, diag = hybrid_retrieve(
                conn,
                req.repository_id,
                req.snapshot_id,
                req.query,
                emb_cfg,
                limit=req.limit,
                expand_graph=req.expand_graph,
            )
        reranked, reranker_mode = rerank_chunks(req.query, chunks, top_k=req.limit)
        diag["reranker"] = reranker_mode
        return {
            "diagnostics": diag,
            "results": [
                {
                    "chunkId": c.chunk_id,
                    "filePath": c.file_path,
                    "language": c.language,
                    "symbolId": c.symbol_id,
                    "symbolName": c.symbol_name,
                    "symbolKind": c.symbol_kind,
                    "startLine": c.start_line,
                    "endLine": c.end_line,
                    "content": c.content,
                    "sources": c.sources,
                    "rrfScore": c.rrf_score,
                    "rerankScore": c.rerank_score,
                    "graphContext": c.graph_context,
                }
                for c in reranked
            ],
        }

    # @app.post("/investigate", tags=["agent"])
    # def investigate(
    #     req: InvestigateRequest,
    #     x_internal_token: str | None = Header(default=None),
    # ) -> dict[str, Any]:
    #     _verify_internal_token(x_internal_token)
    #     emb_cfg = resolve_embedding_config(
    #         req.embedding_config.model_dump(exclude_none=True) if req.embedding_config else None
    #     )
    #     llm_cfg = resolve_llm_config(
    #         req.llm_config.model_dump(exclude_none=True) if req.llm_config else None
    #     )
    #     with get_db_connection() as conn:
    #         ctx = RepoToolContext(
    #             conn=conn,
    #             repository_id=req.repository_id,
    #             snapshot_id=req.snapshot_id,
    #             commit_sha=req.commit_sha,
    #             emb_cfg=emb_cfg,
    #         )
    #         return run_investigation(ctx, llm_cfg, req.question, history=req.history)

    @app.post("/investigate/stream", tags=["agent"])
    def investigate_stream(
        req: InvestigateRequest,
        x_internal_token: str | None = Header(default=None),
    ) -> StreamingResponse:
        _verify_internal_token(x_internal_token)
        emb_cfg = resolve_embedding_config(
            req.embedding_config.model_dump(exclude_none=True) if req.embedding_config else None
        )
        llm_cfg = resolve_llm_config(
            req.llm_config.model_dump(exclude_none=True) if req.llm_config else None
        )

        def event_stream() -> Iterator[str]:
            def sse(event: str, data: Any) -> str:
                return f"event: {event}\ndata: {json.dumps(data)}\n\n"

            yield sse("step", {"step": "starting", "summary": "Initializing LangGraph investigation"})
            try:
                with get_db_connection() as conn:
                    ctx = RepoToolContext(
                        conn=conn,
                        repository_id=req.repository_id,
                        snapshot_id=req.snapshot_id,
                        commit_sha=req.commit_sha,
                        emb_cfg=emb_cfg,
                    )
                    result = run_investigation(ctx, llm_cfg, req.question, history=req.history)
            except Exception as exc:
                yield sse("error", {"message": str(exc)})
                return

            for step_item in result["investigationSteps"]:
                yield sse("step", step_item)

            for chunk in stream_text_chunks(result["answer"]):
                yield sse("token", {"text": chunk})

            yield sse(
                "done",
                {
                    "answer": result["answer"],
                    "citations": result["citations"],
                    "investigationSteps": result["investigationSteps"],
                    "graphNodeIds": result["graphNodeIds"],
                    "insufficientEvidence": result["insufficientEvidence"],
                },
            )

        return StreamingResponse(event_stream(), media_type="text/event-stream")

    return app


app = create_app()
