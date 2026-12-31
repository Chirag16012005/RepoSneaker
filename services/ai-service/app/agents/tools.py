from __future__ import annotations

from collections import deque
from dataclasses import dataclass
from typing import Any

from app.embeddings.provider import EmbeddingProviderConfig
from app.reranking.reranker import rerank_chunks
from app.retrieval.hybrid import (
    RetrievedChunk,
    hybrid_retrieve,
    lexical_fts_search,
    semantic_search,
    symbol_exact_search,
)


@dataclass
class RepoToolContext:
    conn: Any
    repository_id: str
    snapshot_id: str
    commit_sha: str
    emb_cfg: EmbeddingProviderConfig


class InvestigationToolkit:
    """Bounded, commit-scoped read-only intelligence tools over an indexed repository snapshot."""

    def __init__(self, ctx: RepoToolContext) -> None:
        self.ctx = ctx

    def semantic_code_search(self, query: str, limit: int = 8) -> dict[str, Any]:
        rows, status = semantic_search(
            self.ctx.conn,
            self.ctx.repository_id,
            self.ctx.snapshot_id,
            query,
            self.ctx.emb_cfg,
            limit=limit,
        )
        return {"status": status, "count": len(rows), "hits": rows}

    def keyword_and_symbol_search(self, query: str, limit: int = 10) -> dict[str, Any]:
        fts = lexical_fts_search(
            self.ctx.conn, self.ctx.repository_id, self.ctx.snapshot_id, query, limit=limit
        )
        syms = symbol_exact_search(
            self.ctx.conn, self.ctx.repository_id, self.ctx.snapshot_id, query, limit=limit
        )
        return {"lexicalCount": len(fts), "symbolCount": len(syms), "lexical": fts, "symbols": syms}

    def hybrid_search_and_rerank(
        self, query: str, limit: int = 12
    ) -> tuple[list[RetrievedChunk], dict[str, Any]]:
        chunks, diag = hybrid_retrieve(
            self.ctx.conn,
            self.ctx.repository_id,
            self.ctx.snapshot_id,
            query,
            self.ctx.emb_cfg,
            limit=limit,
            expand_graph=True,
        )
        reranked, rerank_mode = rerank_chunks(query, chunks, top_k=limit)
        diag["reranker"] = rerank_mode
        return reranked, diag

    def read_source_file(
        self, file_path: str, start_line: int = 1, end_line: int = 120
    ) -> dict[str, Any]:
        start_line = max(1, start_line)
        end_line = max(start_line, min(start_line + 199, end_line))
        with self.ctx.conn.cursor() as cur:
            cur.execute(
                """
                SELECT path, language, line_count, content
                FROM indexed_files
                WHERE repository_id = %s::uuid
                  AND snapshot_id = %s::uuid
                  AND path = %s
                LIMIT 1
                """,
                (self.ctx.repository_id, self.ctx.snapshot_id, file_path),
            )
            row = cur.fetchone()
        if not row:
            return {"found": False, "filePath": file_path}
        lines = row["content"].splitlines()
        actual_end = min(len(lines), end_line)
        snippet = "\n".join(lines[start_line - 1 : actual_end])
        return {
            "found": True,
            "filePath": row["path"],
            "language": row["language"],
            "totalLines": row["line_count"],
            "startLine": start_line,
            "endLine": actual_end,
            "content": snippet,
        }

    def find_symbol_definition_and_references(self, symbol_name: str) -> dict[str, Any]:
        with self.ctx.conn.cursor() as cur:
            cur.execute(
                """
                SELECT stable_id, file_path, name, qualified_name, kind, signature, start_line, end_line
                FROM symbols
                WHERE repository_id = %s::uuid
                  AND snapshot_id = %s::uuid
                  AND (name ILIKE %s OR qualified_name ILIKE %s)
                ORDER BY CASE WHEN lower(name) = lower(%s) THEN 0 ELSE 1 END, file_path, start_line
                LIMIT 20
                """,
                (
                    self.ctx.repository_id,
                    self.ctx.snapshot_id,
                    f"%{symbol_name}%",
                    f"%{symbol_name}%",
                    symbol_name,
                ),
            )
            defs = list(cur.fetchall())

            cur.execute(
                """
                SELECT from_node_id, from_label, from_file, to_node_id, to_label, to_file, edge_kind, status, line
                FROM dependency_edges
                WHERE repository_id = %s::uuid
                  AND snapshot_id = %s::uuid
                  AND (to_label ILIKE %s OR reference_text ILIKE %s)
                LIMIT 30
                """,
                (
                    self.ctx.repository_id,
                    self.ctx.snapshot_id,
                    f"%{symbol_name}%",
                    f"%{symbol_name}%",
                ),
            )
            refs = list(cur.fetchall())
        return {"definitions": defs, "references": refs}

    def find_callers_and_callees(self, node_or_symbol: str) -> dict[str, Any]:
        with self.ctx.conn.cursor() as cur:
            cur.execute(
                """
                SELECT from_node_id, from_label, from_file, to_node_id, to_label, to_file, edge_kind, status, line
                FROM dependency_edges
                WHERE repository_id = %s::uuid
                  AND snapshot_id = %s::uuid
                  AND edge_kind IN ('call', 'call_dependency', 'inherits', 'implements')
                  AND (
                    to_node_id = %s OR to_label = %s OR
                    from_node_id = %s OR from_label = %s
                  )
                LIMIT 50
                """,
                (
                    self.ctx.repository_id,
                    self.ctx.snapshot_id,
                    node_or_symbol,
                    node_or_symbol,
                    node_or_symbol,
                    node_or_symbol,
                ),
            )
            edges = list(cur.fetchall())
        callers = [
            e for e in edges if e["to_node_id"] == node_or_symbol or e["to_label"] == node_or_symbol
        ]
        callees = [
            e
            for e in edges
            if e["from_node_id"] == node_or_symbol or e["from_label"] == node_or_symbol
        ]
        return {"callers": callers, "callees": callees}

    def explore_file_dependencies(self, file_path: str) -> dict[str, Any]:
        file_node = file_path if file_path.startswith("file:") else f"file:{file_path}"
        with self.ctx.conn.cursor() as cur:
            cur.execute(
                """
                SELECT from_node_id, from_file, to_node_id, to_file, edge_kind, status, reference_text, line
                FROM dependency_edges
                WHERE repository_id = %s::uuid
                  AND snapshot_id = %s::uuid
                  AND edge_kind <> 'defines'
                  AND (from_node_id = %s OR to_node_id = %s OR from_file = %s OR to_file = %s)
                LIMIT 60
                """,
                (
                    self.ctx.repository_id,
                    self.ctx.snapshot_id,
                    file_node,
                    file_node,
                    file_path,
                    file_path,
                ),
            )
            edges = list(cur.fetchall())
        outgoing = [e for e in edges if e["from_file"] == file_path]
        incoming = [e for e in edges if e["to_file"] == file_path]
        return {"filePath": file_path, "outgoing": outgoing, "incoming": incoming}

    def traverse_dependency_path(
        self, from_hint: str, to_hint: str, max_depth: int = 5
    ) -> dict[str, Any]:
        with self.ctx.conn.cursor() as cur:
            cur.execute(
                """
                SELECT from_node_id, to_node_id, edge_kind, status
                FROM dependency_edges
                WHERE repository_id = %s::uuid
                  AND snapshot_id = %s::uuid
                  AND status IN ('resolved', 'ambiguous')
                  AND edge_kind <> 'defines'
                LIMIT 5000
                """,
                (self.ctx.repository_id, self.ctx.snapshot_id),
            )
            edges = list(cur.fetchall())

        adj: dict[str, list[tuple[str, str, str]]] = {}
        nodes: set[str] = set()
        for e in edges:
            adj.setdefault(e["from_node_id"], []).append(
                (e["to_node_id"], e["edge_kind"], e["status"])
            )
            nodes.add(e["from_node_id"])
            nodes.add(e["to_node_id"])

        starts = [n for n in nodes if from_hint.lower() in n.lower()][:5]
        targets = {n for n in nodes if to_hint.lower() in n.lower()}
        if not starts or not targets:
            return {"found": False, "paths": []}

        found_paths: list[list[dict[str, str]]] = []
        for s in starts:
            q: deque[tuple[str, list[dict[str, str]]]] = deque([(s, [{"node": s}])])
            seen = {s}
            while q and len(found_paths) < 3:
                cur_node, path = q.popleft()
                if len(path) > max_depth + 1:
                    continue
                if cur_node in targets and len(path) > 1:
                    found_paths.append(path)
                    continue
                for nxt, kind, status in adj.get(cur_node, []):
                    if nxt not in seen:
                        seen.add(nxt)
                        q.append((nxt, [*path, {"node": nxt, "edgeKind": kind, "status": status}]))
        return {"found": bool(found_paths), "paths": found_paths}

    def get_repository_architecture(self) -> dict[str, Any]:
        with self.ctx.conn.cursor() as cur:
            cur.execute(
                """
                SELECT file_count, symbol_count, edge_count, chunk_count, languages, commit_sha, branch
                FROM repository_snapshots
                WHERE repository_id = %s::uuid AND id = %s::uuid
                LIMIT 1
                """,
                (self.ctx.repository_id, self.ctx.snapshot_id),
            )
            snap = cur.fetchone() or {}

            cur.execute(
                """
                SELECT path, language, line_count
                FROM indexed_files
                WHERE repository_id = %s::uuid AND snapshot_id = %s::uuid
                ORDER BY path
                LIMIT 60
                """,
                (self.ctx.repository_id, self.ctx.snapshot_id),
            )
            files = list(cur.fetchall())

            cur.execute(
                """
                SELECT edge_kind, status, COUNT(*)::int AS count
                FROM dependency_edges
                WHERE repository_id = %s::uuid AND snapshot_id = %s::uuid
                GROUP BY edge_kind, status
                ORDER BY count DESC
                """,
                (self.ctx.repository_id, self.ctx.snapshot_id),
            )
            edge_summary = list(cur.fetchall())
        return {"snapshot": snap, "sampleFiles": files, "edgeSummary": edge_summary}

    def inspect_git_changes(self) -> dict[str, Any]:
        with self.ctx.conn.cursor() as cur:
            cur.execute(
                """
                SELECT id::text, base_ref, head_ref, base_commit_sha, head_commit_sha, summary, created_at
                FROM impact_analyses
                WHERE repository_id = %s::uuid
                ORDER BY created_at DESC
                LIMIT 3
                """,
                (self.ctx.repository_id,),
            )
            rows = list(cur.fetchall())
        return {"recentAnalyses": rows}

    def analyze_change_impact(self, target: str, max_depth: int = 3) -> dict[str, Any]:
        with self.ctx.conn.cursor() as cur:
            cur.execute(
                """
                SELECT from_node_id, from_file, to_node_id, to_file, edge_kind, status
                FROM dependency_edges
                WHERE repository_id = %s::uuid
                  AND snapshot_id = %s::uuid
                  AND edge_kind <> 'defines'
                LIMIT 5000
                """,
                (self.ctx.repository_id, self.ctx.snapshot_id),
            )
            edges = list(cur.fetchall())

        rev: dict[str, list[tuple[str, str, str, str]]] = {}
        seeds: set[str] = set()
        for e in edges:
            rev.setdefault(e["to_node_id"], []).append(
                (e["from_node_id"], e["from_file"], e["edge_kind"], e["status"])
            )
            if target.lower() in e["to_node_id"].lower():
                seeds.add(e["to_node_id"])

        impacted: list[dict[str, Any]] = []
        seen = set(seeds)
        q: deque[tuple[str, int, bool]] = deque([(s, 0, True) for s in list(seeds)[:10]])
        while q and len(impacted) < 30:
            node, dist, confirmed = q.popleft()
            if dist >= max_depth:
                continue
            for caller, caller_file, kind, status in rev.get(node, []):
                is_conf = confirmed and (status == "resolved")
                if caller not in seen:
                    seen.add(caller)
                    impacted.append(
                        {
                            "nodeId": caller,
                            "filePath": caller_file,
                            "distance": dist + 1,
                            "edgeKind": kind,
                            "confirmed": is_conf,
                        }
                    )
                    q.append((caller, dist + 1, is_conf))
        return {"seeds": list(seeds)[:10], "impacted": impacted}
