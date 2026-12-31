import { BadRequestException, Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { GraphQueryInput, SearchQueryInput } from "@reposneaker/contracts";
import type { AppEnv } from "../config/env.validation";
import { DatabaseService } from "../database/database.service";
import { RepositoriesService } from "../repositories/repositories.service";
import { SettingsService } from "../settings/settings.service";

export interface GraphPayloadNode {
  id: string;
  label: string;
  kind: string;
  filePath: string;
  language: string;
  startLine?: number;
  inDegree: number;
  outDegree: number;
}

export interface GraphPayloadEdge {
  id: string;
  source: string;
  target: string;
  kind: string;
  status: string;
  reference: string;
  line: number | null;
}

@Injectable()
export class CodeIntelligenceService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly repositoriesService: RepositoriesService,
    private readonly settingsService: SettingsService,
    private readonly configService: ConfigService<AppEnv, true>,
  ) {}

  async resolveSnapshotId(userId: string, repositoryId: string, requestedSnapshotId?: string): Promise<{ snapshotId: string; commitSha: string }> {
    const repo = await this.repositoriesService.assertOwnedRepository(userId, repositoryId);
    const targetId = requestedSnapshotId ?? repo.latest_snapshot_id;
    if (!targetId) {
      throw new BadRequestException("Repository has no indexed snapshot yet");
    }
    const pool = this.dbService.getPool();
    const res = await pool.query<{ id: string; commit_sha: string }>(
      `SELECT id::text, commit_sha FROM repository_snapshots WHERE id = $1::uuid AND repository_id = $2::uuid LIMIT 1`,
      [targetId, repositoryId],
    );
    if (!res.rows[0]) {
      throw new NotFoundException("Snapshot not found");
    }
    return { snapshotId: res.rows[0].id, commitSha: res.rows[0].commit_sha };
  }

  async listFiles(userId: string, repositoryId: string, snapshotId?: string) {
    const snap = await this.resolveSnapshotId(userId, repositoryId, snapshotId);
    const pool = this.dbService.getPool();
    const res = await pool.query(
      `
      SELECT id::text, path, language, byte_size AS "byteSize",
             line_count AS "lineCount", has_parse_errors AS "hasParseErrors"
      FROM indexed_files
      WHERE repository_id = $1::uuid AND snapshot_id = $2::uuid
      ORDER BY path ASC
      `,
      [repositoryId, snap.snapshotId],
    );
    return { snapshotId: snap.snapshotId, commitSha: snap.commitSha, files: res.rows };
  }

  async getFile(userId: string, repositoryId: string, filePath: string, snapshotId?: string) {
    if (!filePath || filePath.includes("..") || filePath.startsWith("/")) {
      throw new BadRequestException("Invalid file path");
    }
    const snap = await this.resolveSnapshotId(userId, repositoryId, snapshotId);
    const pool = this.dbService.getPool();
    const fileRes = await pool.query<{
      id: string;
      path: string;
      language: string;
      byte_size: number;
      line_count: number;
      has_parse_errors: boolean;
      content: string;
    }>(
      `
      SELECT id::text, path, language, byte_size, line_count, has_parse_errors, content
      FROM indexed_files
      WHERE repository_id = $1::uuid AND snapshot_id = $2::uuid AND path = $3
      LIMIT 1
      `,
      [repositoryId, snap.snapshotId, filePath],
    );
    const file = fileRes.rows[0];
    if (!file) {
      throw new NotFoundException(`File '${filePath}' not found in snapshot`);
    }

    const symbolsRes = await pool.query(
      `
      SELECT stable_id AS "id", name, qualified_name AS "qualifiedName", scope, kind, signature,
             start_line AS "startLine", start_column AS "startColumn",
             end_line AS "endLine", end_column AS "endColumn"
      FROM symbols
      WHERE repository_id = $1::uuid AND snapshot_id = $2::uuid AND file_path = $3
      ORDER BY start_line ASC
      `,
      [repositoryId, snap.snapshotId, filePath],
    );

    return {
      snapshotId: snap.snapshotId,
      commitSha: snap.commitSha,
      file: {
        id: file.id,
        path: file.path,
        language: file.language,
        byteSize: file.byte_size,
        lineCount: file.line_count,
        hasParseErrors: file.has_parse_errors,
        content: file.content,
      },
      symbols: symbolsRes.rows,
    };
  }

  async listSymbols(
    userId: string,
    repositoryId: string,
    filters: { q?: string; kind?: string; file?: string; snapshotId?: string },
  ) {
    const snap = await this.resolveSnapshotId(userId, repositoryId, filters.snapshotId);
    const pool = this.dbService.getPool();
    const res = await pool.query(
      `
      SELECT stable_id AS "id", file_path AS "filePath", name, qualified_name AS "qualifiedName",
             scope, kind, language, signature, start_line AS "startLine", end_line AS "endLine"
      FROM symbols
      WHERE repository_id = $1::uuid
        AND snapshot_id = $2::uuid
        AND ($3::text IS NULL OR name ILIKE $3 OR qualified_name ILIKE $3)
        AND ($4::text IS NULL OR kind = $4)
        AND ($5::text IS NULL OR file_path = $5)
      ORDER BY file_path ASC, start_line ASC
      LIMIT 300
      `,
      [
        repositoryId,
        snap.snapshotId,
        filters.q ? `%${filters.q}%` : null,
        filters.kind ?? null,
        filters.file ?? null,
      ],
    );
    return { snapshotId: snap.snapshotId, commitSha: snap.commitSha, symbols: res.rows };
  }

  async getGraph(userId: string, repositoryId: string, query: GraphQueryInput) {
    const snap = await this.resolveSnapshotId(userId, repositoryId, query.snapshotId);
    const pool = this.dbService.getPool();

    const filesRes = await pool.query<{ path: string; language: string }>(
      `SELECT path, language FROM indexed_files WHERE repository_id = $1::uuid AND snapshot_id = $2::uuid`,
      [repositoryId, snap.snapshotId],
    );
    const fileLangMap = new Map<string, string>(
      filesRes.rows.map((f: { path: string; language: string }) => [f.path, f.language]),
    );

    const symbolsRes = await pool.query<{
      stable_id: string;
      file_path: string;
      name: string;
      kind: string;
      language: string;
      start_line: number;
    }>(
      `SELECT stable_id, file_path, name, kind, language, start_line FROM symbols WHERE repository_id = $1::uuid AND snapshot_id = $2::uuid`,
      [repositoryId, snap.snapshotId],
    );

    const nodeMeta = new Map<string, GraphPayloadNode>();
    for (const f of filesRes.rows) {
      const id = `file:${f.path}`;
      nodeMeta.set(id, {
        id,
        label: f.path,
        kind: "file",
        filePath: f.path,
        language: f.language,
        startLine: 1,
        inDegree: 0,
        outDegree: 0,
      });
    }
    for (const s of symbolsRes.rows) {
      const id = `symbol:${s.file_path}:${s.stable_id}`;
      nodeMeta.set(id, {
        id,
        label: s.name,
        kind: s.kind,
        filePath: s.file_path,
        language: s.language,
        startLine: s.start_line,
        inDegree: 0,
        outDegree: 0,
      });
    }

    const edgesRes = await pool.query<{
      id: string;
      from_node_id: string;
      from_kind: string;
      from_label: string;
      from_file: string;
      to_node_id: string;
      to_kind: string;
      to_label: string;
      to_file: string | null;
      edge_kind: string;
      status: string;
      reference_text: string;
      line: number | null;
    }>(
      `
      SELECT id::text, from_node_id, from_kind, from_label, from_file,
             to_node_id, to_kind, to_label, to_file, edge_kind, status, reference_text, line
      FROM dependency_edges
      WHERE repository_id = $1::uuid AND snapshot_id = $2::uuid
      `,
      [repositoryId, snap.snapshotId],
    );

    // Filter edges according to graph view level & user filters
    const filteredEdges: GraphPayloadEdge[] = [];
    for (const e of edgesRes.rows) {
      if (query.level === "file") {
        if (!e.from_node_id.startsWith("file:") || e.edge_kind === "defines") continue;
      } else if (query.level === "symbol") {
        if (e.edge_kind === "defines") continue;
      }
      if (query.edgeKind && e.edge_kind !== query.edgeKind) continue;
      if (query.status && e.status !== query.status) continue;
      if (query.language) {
        const fromLang = nodeMeta.get(e.from_node_id)?.language ?? fileLangMap.get(e.from_file);
        if (fromLang !== query.language) continue;
      }

      if (!nodeMeta.has(e.from_node_id)) {
        nodeMeta.set(e.from_node_id, {
          id: e.from_node_id,
          label: e.from_label,
          kind: e.from_kind,
          filePath: e.from_file,
          language: fileLangMap.get(e.from_file) ?? "unknown",
          inDegree: 0,
          outDegree: 0,
        });
      }
      if (!nodeMeta.has(e.to_node_id)) {
        nodeMeta.set(e.to_node_id, {
          id: e.to_node_id,
          label: e.to_label,
          kind: e.to_kind,
          filePath: e.to_file ?? "",
          language: e.to_file ? (fileLangMap.get(e.to_file) ?? "unknown") : "unknown",
          inDegree: 0,
          outDegree: 0,
        });
      }

      filteredEdges.push({
        id: e.id,
        source: e.from_node_id,
        target: e.to_node_id,
        kind: e.edge_kind,
        status: e.status,
        reference: e.reference_text,
        line: e.line,
      });
    }

    for (const edge of filteredEdges) {
      const s = nodeMeta.get(edge.source);
      const t = nodeMeta.get(edge.target);
      if (s) s.outDegree += 1;
      if (t) t.inDegree += 1;
    }

    // Determine visible node set based on level, search, centerNodeId BFS depth, and limit
    let candidateNodes = Array.from(nodeMeta.values()).filter((n) => {
      if (query.level === "file" && n.kind !== "file" && n.inDegree + n.outDegree === 0) {
        return false;
      }
      if (query.level === "symbol" && n.kind === "file" && n.inDegree + n.outDegree === 0) {
        return false;
      }
      if (query.language && n.language !== query.language && n.language !== "unknown") {
        return false;
      }
      return true;
    });

    if (query.centerNodeId) {
      const adj = new Map<string, string[]>();
      for (const edge of filteredEdges) {
        const list1 = adj.get(edge.source) ?? [];
        list1.push(edge.target);
        adj.set(edge.source, list1);

        const list2 = adj.get(edge.target) ?? [];
        list2.push(edge.source);
        adj.set(edge.target, list2);
      }

      const visited = new Set<string>([query.centerNodeId]);
      const queue: Array<{ id: string; depth: number }> = [{ id: query.centerNodeId, depth: 0 }];
      while (queue.length > 0 && visited.size < query.limit) {
        const cur = queue.shift()!;
        if (cur.depth >= query.depth) continue;
        for (const nxt of adj.get(cur.id) ?? []) {
          if (!visited.has(nxt)) {
            visited.add(nxt);
            queue.push({ id: nxt, depth: cur.depth + 1 });
            if (visited.size >= query.limit) break;
          }
        }
      }
      candidateNodes = candidateNodes.filter((n) => visited.has(n.id));
    } else if (query.search) {
      const needle = query.search.toLowerCase();
      const matched = new Set(
        candidateNodes
          .filter(
            (n) =>
              n.label.toLowerCase().includes(needle) ||
              n.filePath.toLowerCase().includes(needle),
          )
          .map((n) => n.id),
      );
      // Include 1-hop neighbors of search matches for context
      const expanded = new Set(matched);
      for (const edge of filteredEdges) {
        if (matched.has(edge.source)) expanded.add(edge.target);
        if (matched.has(edge.target)) expanded.add(edge.source);
      }
      candidateNodes = candidateNodes.filter((n) => expanded.has(n.id));
    }

    const totalNodes = candidateNodes.length;
    candidateNodes.sort((a, b) => b.inDegree + b.outDegree - (a.inDegree + a.outDegree));
    const limitedNodes = candidateNodes.slice(0, query.limit);
    const visibleSet = new Set(limitedNodes.map((n) => n.id));
    const visibleEdges = filteredEdges.filter(
      (e) => visibleSet.has(e.source) && visibleSet.has(e.target),
    );

    return {
      snapshotId: snap.snapshotId,
      commitSha: snap.commitSha,
      totalNodes,
      totalEdges: filteredEdges.length,
      truncated: totalNodes > limitedNodes.length,
      nodes: limitedNodes,
      edges: visibleEdges,
    };
  }

  async getNodeDetails(userId: string, repositoryId: string, nodeId: string, snapshotId?: string) {
    const snap = await this.resolveSnapshotId(userId, repositoryId, snapshotId);
    const pool = this.dbService.getPool();

    const edgesRes = await pool.query<{
      id: string;
      from_node_id: string;
      from_label: string;
      from_file: string;
      to_node_id: string;
      to_label: string;
      to_file: string | null;
      edge_kind: string;
      status: string;
      reference_text: string;
      line: number | null;
    }>(
      `
      SELECT id::text, from_node_id, from_label, from_file, to_node_id, to_label, to_file,
             edge_kind, status, reference_text, line
      FROM dependency_edges
      WHERE repository_id = $1::uuid AND snapshot_id = $2::uuid
        AND (from_node_id = $3 OR to_node_id = $3)
      LIMIT 120
      `,
      [repositoryId, snap.snapshotId, nodeId],
    );

    let filePath = "";
    let startLine = 1;
    let endLine = 60;
    let symbol: Record<string, unknown> | null = null;

    if (nodeId.startsWith("symbol:")) {
      const rest = nodeId.slice("symbol:".length);
      const colonIdx = rest.indexOf(":");
      if (colonIdx > 0) {
        filePath = rest.slice(0, colonIdx);
        const stableId = rest.slice(colonIdx + 1);
        const symRes = await pool.query(
          `
          SELECT stable_id AS "id", file_path AS "filePath", name, qualified_name AS "qualifiedName",
                 scope, kind, language, signature, start_line AS "startLine", end_line AS "endLine"
          FROM symbols
          WHERE repository_id = $1::uuid AND snapshot_id = $2::uuid AND stable_id = $3 AND file_path = $4
          LIMIT 1
          `,
          [repositoryId, snap.snapshotId, stableId, filePath],
        );
        if (symRes.rows[0]) {
          symbol = symRes.rows[0];
          startLine = Math.max(1, Number(symRes.rows[0].startLine) - 2);
          endLine = Number(symRes.rows[0].endLine) + 4;
        }
      }
    } else if (nodeId.startsWith("file:")) {
      filePath = nodeId.slice("file:".length);
    }

    let sourcePreview = "";
    let language = "plaintext";
    if (filePath) {
      const fileRes = await pool.query<{ content: string; language: string }>(
        `SELECT content, language FROM indexed_files WHERE repository_id = $1::uuid AND snapshot_id = $2::uuid AND path = $3 LIMIT 1`,
        [repositoryId, snap.snapshotId, filePath],
      );
      if (fileRes.rows[0]) {
        language = fileRes.rows[0].language;
        const lines = fileRes.rows[0].content.split(/\r?\n/);
        sourcePreview = lines.slice(startLine - 1, Math.min(lines.length, endLine)).join("\n");
      }
    }

    return {
      snapshotId: snap.snapshotId,
      nodeId,
      filePath,
      language,
      startLine,
      endLine,
      symbol,
      sourcePreview,
      incoming: edgesRes.rows.filter(
        (e: { to_node_id: string; edge_kind: string }) =>
          e.to_node_id === nodeId && e.edge_kind !== "defines",
      ),
      outgoing: edgesRes.rows.filter(
        (e: { from_node_id: string; edge_kind: string }) =>
          e.from_node_id === nodeId && e.edge_kind !== "defines",
      ),
    };
  }

  async search(userId: string, repositoryId: string, query: SearchQueryInput) {
    const snap = await this.resolveSnapshotId(userId, repositoryId, query.snapshotId);
    const creds = await this.settingsService.resolveDecryptedForUser(userId);
    const aiUrl = this.configService.get("AI_SERVICE_URL", { infer: true }).replace(/\/+$/, "");
    const token = this.configService.get("AI_INTERNAL_TOKEN", { infer: true });

    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (token) headers["x-internal-token"] = token;
      const resp = await fetch(`${aiUrl}/retrieve`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          repository_id: repositoryId,
          snapshot_id: snap.snapshotId,
          query: query.q,
          limit: query.limit,
          expand_graph: true,
        }),
      });
      if (resp.ok) {
        return await resp.json();
      }
    } catch {
      // Fallback to direct PostgreSQL FTS + symbol query if ai-service is offline
    }

    const pool = this.dbService.getPool();
    const fallback = await pool.query(
      `
      SELECT id::text AS "chunkId", file_path AS "filePath", language, symbol_id AS "symbolId",
             symbol_name AS "symbolName", symbol_kind AS "symbolKind",
             start_line AS "startLine", end_line AS "endLine", content
      FROM code_chunks
      WHERE repository_id = $1::uuid AND snapshot_id = $2::uuid
        AND (search_vector @@ websearch_to_tsquery('english', $3) OR content ILIKE $4 OR COALESCE(symbol_name,'') ILIKE $4)
      LIMIT $5
      `,
      [repositoryId, snap.snapshotId, query.q, `%${query.q}%`, query.limit],
    );
    return {
      diagnostics: { fallback: "postgres_fts" },
      results: fallback.rows,
    };
  }
}
