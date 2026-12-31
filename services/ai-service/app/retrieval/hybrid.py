from __future__ import annotations

import logging
from dataclasses import dataclass, field
from typing import Any

from app.embeddings.provider import (
    EmbeddingProviderConfig,
    generate_embeddings_batch,
)

logger = logging.getLogger(__name__)


@dataclass
class RetrievedChunk:
    chunk_id: str
    file_path: str
    language: str
    symbol_id: str | None
    symbol_name: str | None
    symbol_kind: str | None
    start_line: int
    end_line: int
    content: str
    token_estimate: int
    sources: list[str] = field(default_factory=list)
    semantic_score: float = 0.0
    lexical_score: float = 0.0
    symbol_score: float = 0.0
    graph_score: float = 0.0
    rrf_score: float = 0.0
    rerank_score: float = 0.0
    graph_context: list[str] = field(default_factory=list)


def reciprocal_rank_fusion(
    ranked_lists: dict[str, list[tuple[str, float]]],
    weights: dict[str, float] | None = None,
    k: int = 60,
) -> dict[str, float]:
    """Compute Reciprocal Rank Fusion scores across multiple named retrieval lists."""
    weights = weights or {}
    fused: dict[str, float] = {}
    for source_name, items in ranked_lists.items():
        weight = weights.get(source_name, 1.0)
        for rank_zero, (item_id, _raw_score) in enumerate(items):
            rank = rank_zero + 1
            fused[item_id] = fused.get(item_id, 0.0) + (weight / (k + rank))
    return fused


def semantic_search(
    conn: Any,
    repository_id: str,
    snapshot_id: str,
    query: str,
    emb_cfg: EmbeddingProviderConfig,
    limit: int = 20,
) -> tuple[list[dict[str, Any]], str]:
    """Query pgvector cosine similarity scoped to repository and snapshot."""
    if emb_cfg.provider == "none":
        return [], "embedding_provider_unconfigured"

    try:
        query_vec = generate_embeddings_batch([query], emb_cfg)[0]
    except Exception as exc:
        logger.warning("Semantic query embedding failed: %s", exc)
        return [], f"embedding_error: {exc}"

    vec_literal = "[" + ",".join(f"{v:.8f}" for v in query_vec) + "]"
    dim = len(query_vec)

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                c.id::text AS chunk_id,
                c.file_path,
                c.language,
                c.symbol_id,
                c.symbol_name,
                c.symbol_kind,
                c.start_line,
                c.end_line,
                c.content,
                c.token_estimate,
                1.0 - (ce.embedding <=> %s::vector) AS score
            FROM chunk_embeddings ce
            JOIN code_chunks c ON c.id = ce.chunk_id
            WHERE ce.repository_id = %s::uuid
              AND ce.snapshot_id = %s::uuid
              AND ce.model_name = %s
              AND ce.dimensions = %s
            ORDER BY ce.embedding <=> %s::vector
            LIMIT %s
            """,
            (vec_literal, repository_id, snapshot_id, emb_cfg.model, dim, vec_literal, limit),
        )
        return list(cur.fetchall()), "ok"


def lexical_fts_search(
    conn: Any,
    repository_id: str,
    snapshot_id: str,
    query: str,
    limit: int = 20,
) -> list[dict[str, Any]]:
    """Query PostgreSQL Full-Text Search (tsvector + ts_rank_cd) scoped to snapshot."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                id::text AS chunk_id,
                file_path,
                language,
                symbol_id,
                symbol_name,
                symbol_kind,
                start_line,
                end_line,
                content,
                token_estimate,
                ts_rank_cd(search_vector, websearch_to_tsquery('english', %s)) AS score
            FROM code_chunks
            WHERE repository_id = %s::uuid
              AND snapshot_id = %s::uuid
              AND search_vector @@ websearch_to_tsquery('english', %s)
            ORDER BY score DESC
            LIMIT %s
            """,
            (query, repository_id, snapshot_id, query, limit),
        )
        rows = list(cur.fetchall())
        if rows:
            return rows

        # Substring fallback for identifier/snake_case queries that FTS stemmer misses
        tokens = [
            tok.strip()
            for tok in query.replace(".", " ").replace("::", " ").split()
            if len(tok.strip()) >= 3
        ]
        if not tokens:
            return []
        pattern = f"%{tokens[0]}%"
        cur.execute(
            """
            SELECT
                id::text AS chunk_id,
                file_path,
                language,
                symbol_id,
                symbol_name,
                symbol_kind,
                start_line,
                end_line,
                content,
                token_estimate,
                0.25 AS score
            FROM code_chunks
            WHERE repository_id = %s::uuid
              AND snapshot_id = %s::uuid
              AND (content ILIKE %s OR file_path ILIKE %s OR COALESCE(symbol_name, '') ILIKE %s)
            LIMIT %s
            """,
            (repository_id, snapshot_id, pattern, pattern, pattern, limit),
        )
        return list(cur.fetchall())


def symbol_exact_search(
    conn: Any,
    repository_id: str,
    snapshot_id: str,
    query: str,
    limit: int = 20,
) -> list[dict[str, Any]]:
    """Query exact and pg_trgm symbol names, joined to their corresponding code chunks."""
    tokens = [
        tok.strip("()[]{}.,:;\"'`")
        for tok in query.split()
        if len(tok.strip("()[]{}.,:;\"'`")) >= 2
    ]
    if not tokens:
        return []

    like_patterns = [f"%{t}%" for t in tokens[:5]]
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT DISTINCT ON (c.id)
                c.id::text AS chunk_id,
                c.file_path,
                c.language,
                c.symbol_id,
                c.symbol_name,
                c.symbol_kind,
                c.start_line,
                c.end_line,
                c.content,
                c.token_estimate,
                GREATEST(
                    CASE WHEN lower(s.name) = ANY(%s) THEN 1.0 ELSE 0.0 END,
                    similarity(s.name, %s)
                ) AS score
            FROM symbols s
            JOIN code_chunks c
              ON c.snapshot_id = s.snapshot_id
             AND c.file_path = s.file_path
             AND (c.symbol_id = s.stable_id OR (c.start_line <= s.start_line AND c.end_line >= s.start_line))
            WHERE s.repository_id = %s::uuid
              AND s.snapshot_id = %s::uuid
              AND (
                lower(s.name) = ANY(%s)
                OR s.name ILIKE ANY(%s)
                OR s.qualified_name ILIKE ANY(%s)
                OR s.name %% %s
              )
            ORDER BY c.id, score DESC
            LIMIT %s
            """,
            (
                [t.lower() for t in tokens],
                tokens[0],
                repository_id,
                snapshot_id,
                [t.lower() for t in tokens],
                like_patterns,
                like_patterns,
                tokens[0],
                limit,
            ),
        )
        rows = list(cur.fetchall())
        rows.sort(key=lambda r: float(r["score"]), reverse=True)
        return rows


def expand_with_dependency_graph(
    conn: Any,
    repository_id: str,
    snapshot_id: str,
    seed_chunks: list[RetrievedChunk],
    max_neighbors: int = 8,
) -> list[RetrievedChunk]:
    """Expand seed symbols/files along resolved dependency_edges (1-hop callers/callees/imports)."""
    seed_node_ids: list[str] = []
    for ch in seed_chunks[:6]:
        if ch.symbol_id:
            seed_node_ids.append(f"symbol:{ch.file_path}:{ch.symbol_id}")
        seed_node_ids.append(f"file:{ch.file_path}")

    if not seed_node_ids:
        return []

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT from_node_id, from_file, to_node_id, to_file, edge_kind, status, reference_text
            FROM dependency_edges
            WHERE repository_id = %s::uuid
              AND snapshot_id = %s::uuid
              AND status = 'resolved'
              AND edge_kind <> 'defines'
              AND (from_node_id = ANY(%s) OR to_node_id = ANY(%s))
            LIMIT 40
            """,
            (repository_id, snapshot_id, seed_node_ids, seed_node_ids),
        )
        edges = list(cur.fetchall())

    if not edges:
        return []

    seed_set = set(seed_node_ids)
    neighbor_nodes: dict[str, list[str]] = {}
    neighbor_files: set[str] = set()
    for e in edges:
        if e["from_node_id"] in seed_set and e["to_node_id"] not in seed_set:
            neighbor_nodes.setdefault(e["to_node_id"], []).append(
                f"{e['from_node_id']} --{e['edge_kind']}--> {e['to_node_id']}"
            )
            if e["to_file"]:
                neighbor_files.add(e["to_file"])
        if e["to_node_id"] in seed_set and e["from_node_id"] not in seed_set:
            neighbor_nodes.setdefault(e["from_node_id"], []).append(
                f"{e['from_node_id']} --{e['edge_kind']}--> {e['to_node_id']}"
            )
            if e["from_file"]:
                neighbor_files.add(e["from_file"])

    if not neighbor_files:
        return []

    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT
                id::text AS chunk_id,
                file_path,
                language,
                symbol_id,
                symbol_name,
                symbol_kind,
                start_line,
                end_line,
                content,
                token_estimate
            FROM code_chunks
            WHERE repository_id = %s::uuid
              AND snapshot_id = %s::uuid
              AND file_path = ANY(%s)
            ORDER BY file_path, chunk_index
            LIMIT %s
            """,
            (repository_id, snapshot_id, list(neighbor_files), max_neighbors * 2),
        )
        candidate_rows = list(cur.fetchall())

    existing_ids = {ch.chunk_id for ch in seed_chunks}
    expanded: list[RetrievedChunk] = []
    for row in candidate_rows:
        if row["chunk_id"] in existing_ids:
            continue
        sym_node = f"symbol:{row['file_path']}:{row['symbol_id']}" if row["symbol_id"] else ""
        file_node = f"file:{row['file_path']}"
        reasons = neighbor_nodes.get(sym_node) or neighbor_nodes.get(file_node) or []
        if not reasons:
            continue
        expanded.append(
            RetrievedChunk(
                chunk_id=row["chunk_id"],
                file_path=row["file_path"],
                language=row["language"],
                symbol_id=row["symbol_id"],
                symbol_name=row["symbol_name"],
                symbol_kind=row["symbol_kind"],
                start_line=int(row["start_line"]),
                end_line=int(row["end_line"]),
                content=row["content"],
                token_estimate=int(row["token_estimate"]),
                sources=["graph"],
                graph_score=0.5,
                graph_context=reasons[:3],
            )
        )
        if len(expanded) >= max_neighbors:
            break
    return expanded


def hybrid_retrieve(
    conn: Any,
    repository_id: str,
    snapshot_id: str,
    query: str,
    emb_cfg: EmbeddingProviderConfig,
    limit: int = 15,
    expand_graph: bool = True,
) -> tuple[list[RetrievedChunk], dict[str, Any]]:
    """Run vector + FTS + exact/trigram symbol retrieval, fuse with RRF, and expand via graph."""
    sem_rows, sem_status = semantic_search(
        conn, repository_id, snapshot_id, query, emb_cfg, limit=25
    )
    fts_rows = lexical_fts_search(conn, repository_id, snapshot_id, query, limit=25)
    sym_rows = symbol_exact_search(conn, repository_id, snapshot_id, query, limit=25)

    by_id: dict[str, RetrievedChunk] = {}

    def ensure_chunk(row: dict[str, Any]) -> RetrievedChunk:
        cid = row["chunk_id"]
        if cid not in by_id:
            by_id[cid] = RetrievedChunk(
                chunk_id=cid,
                file_path=row["file_path"],
                language=row["language"],
                symbol_id=row["symbol_id"],
                symbol_name=row["symbol_name"],
                symbol_kind=row["symbol_kind"],
                start_line=int(row["start_line"]),
                end_line=int(row["end_line"]),
                content=row["content"],
                token_estimate=int(row["token_estimate"]),
            )
        return by_id[cid]

    ranked_lists: dict[str, list[tuple[str, float]]] = {}
    if sem_rows:
        ranked_lists["semantic"] = []
        for row in sem_rows:
            ch = ensure_chunk(row)
            ch.semantic_score = float(row["score"])
            if "semantic" not in ch.sources:
                ch.sources.append("semantic")
            ranked_lists["semantic"].append((ch.chunk_id, ch.semantic_score))

    if fts_rows:
        ranked_lists["lexical"] = []
        for row in fts_rows:
            ch = ensure_chunk(row)
            ch.lexical_score = float(row["score"])
            if "lexical" not in ch.sources:
                ch.sources.append("lexical")
            ranked_lists["lexical"].append((ch.chunk_id, ch.lexical_score))

    if sym_rows:
        ranked_lists["symbol"] = []
        for row in sym_rows:
            ch = ensure_chunk(row)
            ch.symbol_score = float(row["score"])
            if "symbol" not in ch.sources:
                ch.sources.append("symbol")
            ranked_lists["symbol"].append((ch.chunk_id, ch.symbol_score))

    fused_scores = reciprocal_rank_fusion(
        ranked_lists,
        weights={"semantic": 1.15, "symbol": 1.25, "lexical": 1.0},
    )

    for cid, score in fused_scores.items():
        by_id[cid].rrf_score = score

    ranked = sorted(by_id.values(), key=lambda c: c.rrf_score, reverse=True)[:limit]

    if expand_graph and ranked:
        neighbors = expand_with_dependency_graph(
            conn, repository_id, snapshot_id, ranked, max_neighbors=min(6, limit)
        )
        for nb in neighbors:
            nb.rrf_score = 0.01
            ranked.append(nb)

    diagnostics = {
        "semanticStatus": sem_status,
        "semanticHits": len(sem_rows),
        "lexicalHits": len(fts_rows),
        "symbolHits": len(sym_rows),
        "fusedCount": len(ranked),
    }
    return ranked, diagnostics
