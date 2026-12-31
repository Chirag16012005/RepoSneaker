import { BadRequestException, Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { ImpactRequestInput } from "@reposneaker/contracts";
import type {
  EdgeStatus,
  ImpactAnalysisResultDto,
  ImpactedSymbolDto,
} from "@reposneaker/shared-types";
import { computeGitDiffSummary, resolveSafeWorkspaceDir, runGit } from "@reposneaker/workers";
import * as fs from "fs";
import type { AppEnv } from "../config/env.validation";
import { DatabaseService } from "../database/database.service";
import { RepositoriesService } from "../repositories/repositories.service";

@Injectable()
export class ImpactService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly repositoriesService: RepositoriesService,
    private readonly configService: ConfigService<AppEnv, true>,
  ) {}

  async listAnalyses(userId: string, repositoryId: string) {
    await this.repositoriesService.assertOwnedRepository(userId, repositoryId);
    const pool = this.dbService.getPool();
    const res = await pool.query(
      `
      SELECT id::text, repository_id::text AS "repositoryId", base_ref AS "baseRef",
             head_ref AS "headRef", base_commit_sha AS "baseCommitSha",
             head_commit_sha AS "headCommitSha", summary, created_at AS "createdAt"
      FROM impact_analyses
      WHERE repository_id = $1::uuid AND user_id = $2::uuid
      ORDER BY created_at DESC
      LIMIT 20
      `,
      [repositoryId, userId],
    );
    return res.rows;
  }

  async analyzeImpact(
    userId: string,
    repositoryId: string,
    input: ImpactRequestInput,
  ): Promise<ImpactAnalysisResultDto> {
    const repo = await this.repositoriesService.assertOwnedRepository(userId, repositoryId);
    if (!repo.latest_snapshot_id) {
      throw new BadRequestException("Repository must be indexed before running impact analysis");
    }

    const workspaceRoot = this.configService.get("REPO_WORKSPACE_ROOT", { infer: true });
    const workspaceDir = resolveSafeWorkspaceDir(workspaceRoot, repositoryId);
    if (!fs.existsSync(workspaceDir)) {
      throw new BadRequestException("Repository workspace is not available on disk; please re-index first");
    }

    try {
      await runGit(workspaceDir, ["fetch", "--all", "--tags"]);
    } catch {
      // Offline/local commits may still resolve cleanly without remote fetch
    }

    const diff = await computeGitDiffSummary(workspaceDir, input.baseRef, input.headRef);
    const pool = this.dbService.getPool();

    // Prefer snapshot matching headCommitSha or baseCommitSha, falling back to latest_snapshot_id
    const snapRes = await pool.query<{ id: string; commit_sha: string }>(
      `
      SELECT id::text, commit_sha
      FROM repository_snapshots
      WHERE repository_id = $1::uuid AND commit_sha = ANY($2) AND status = 'ready'
      `,
      [repositoryId, [diff.headCommitSha, diff.baseCommitSha]],
    );
    const headSnap = snapRes.rows.find(
      (s: { id: string; commit_sha: string }) => s.commit_sha === diff.headCommitSha,
    );
    const baseSnap = snapRes.rows.find(
      (s: { id: string; commit_sha: string }) => s.commit_sha === diff.baseCommitSha,
    );
    const analysisSnapshotId = headSnap?.id ?? baseSnap?.id ?? repo.latest_snapshot_id;

    // Map changed file line ranges to directly modified symbols
    const changedPaths = diff.changedFiles.map((f) => f.path).filter(Boolean);
    const symRows =
      changedPaths.length > 0
        ? (
            await pool.query<{
              stable_id: string;
              name: string;
              kind: string;
              file_path: string;
              start_line: number;
              end_line: number;
            }>(
              `
              SELECT stable_id, name, kind, file_path, start_line, end_line
              FROM symbols
              WHERE repository_id = $1::uuid AND snapshot_id = $2::uuid
                AND file_path = ANY($3)
              `,
              [repositoryId, analysisSnapshotId, changedPaths],
            )
          ).rows
        : [];

    const diffByPath = new Map(diff.changedFiles.map((f) => [f.path, f]));
    const directlyModifiedSymbols: ImpactAnalysisResultDto["directlyModifiedSymbols"] = [];
    const seedNodeIds = new Set<string>();

    for (const f of diff.changedFiles) {
      if (f.path) seedNodeIds.add(`file:${f.path}`);
    }

    for (const sym of symRows) {
      const fileDiff = diffByPath.get(sym.file_path);
      if (!fileDiff) continue;
      const overlaps =
        fileDiff.changedLineRanges.length === 0 ||
        fileDiff.changedLineRanges.some(
          (r) => !(r.end < sym.start_line || r.start > sym.end_line),
        );
      if (overlaps) {
        const nodeId = `symbol:${sym.file_path}:${sym.stable_id}`;
        seedNodeIds.add(nodeId);
        directlyModifiedSymbols.push({
          nodeId,
          name: sym.name,
          kind: sym.kind,
          filePath: sym.file_path,
          startLine: sym.start_line,
          endLine: sym.end_line,
        });
      }
    }

    // Load dependency graph for reverse blast-radius traversal
    const edgeRows = (
      await pool.query<{
        from_node_id: string;
        from_kind: string;
        from_label: string;
        from_file: string;
        to_node_id: string;
        edge_kind: string;
        status: EdgeStatus;
      }>(
        `
        SELECT from_node_id, from_kind, from_label, from_file, to_node_id, edge_kind, status
        FROM dependency_edges
        WHERE repository_id = $1::uuid AND snapshot_id = $2::uuid
          AND edge_kind <> 'defines'
          AND status IN ('resolved', 'ambiguous')
        `,
        [repositoryId, analysisSnapshotId],
      )
    ).rows;

    const reverseAdj = new Map<
      string,
      Array<{
        fromNodeId: string;
        fromKind: string;
        fromLabel: string;
        fromFile: string;
        edgeKind: string;
        status: EdgeStatus;
      }>
    >();

    for (const e of edgeRows) {
      const list = reverseAdj.get(e.to_node_id) ?? [];
      list.push({
        fromNodeId: e.from_node_id,
        fromKind: e.from_kind,
        fromLabel: e.from_label,
        fromFile: e.from_file,
        edgeKind: e.edge_kind,
        status: e.status,
      });
      reverseAdj.set(e.to_node_id, list);
    }

    interface QueueItem {
      nodeId: string;
      distance: number;
      confirmed: boolean;
      nodes: string[];
      edgeKinds: string[];
      statuses: EdgeStatus[];
    }

    const queue: QueueItem[] = Array.from(seedNodeIds).map((id) => ({
      nodeId: id,
      distance: 0,
      confirmed: true,
      nodes: [id],
      edgeKinds: [],
      statuses: [],
    }));
    const visited = new Set<string>(seedNodeIds);
    const impactedSymbols: ImpactedSymbolDto[] = [];
    const impactedFileMap = new Map<string, { confirmed: boolean; distance: number }>();

    while (queue.length > 0 && impactedSymbols.length < 120) {
      const cur = queue.shift()!;
      if (cur.distance >= input.maxDepth) continue;

      for (const caller of reverseAdj.get(cur.nodeId) ?? []) {
        const nextConfirmed =
          cur.confirmed &&
          caller.status === "resolved" &&
          caller.edgeKind !== "call_dependency";
        if (visited.has(caller.fromNodeId)) continue;
        visited.add(caller.fromNodeId);

        const nextDist = cur.distance + 1;
        const nextNodes = [...cur.nodes, caller.fromNodeId];
        const nextKinds = [...cur.edgeKinds, caller.edgeKind];
        const nextStatuses = [...cur.statuses, caller.status];

        impactedSymbols.push({
          nodeId: caller.fromNodeId,
          name: caller.fromLabel,
          kind: caller.fromKind,
          filePath: caller.fromFile,
          startLine: 1,
          confirmed: nextConfirmed,
          distance: nextDist,
          path: {
            nodes: nextNodes,
            edgeKinds: nextKinds,
            statuses: nextStatuses,
            confirmed: nextConfirmed,
          },
        });

        if (caller.fromFile) {
          const prevFile = impactedFileMap.get(caller.fromFile);
          if (!prevFile) {
            impactedFileMap.set(caller.fromFile, {
              confirmed: nextConfirmed,
              distance: nextDist,
            });
          } else {
            prevFile.confirmed = prevFile.confirmed || nextConfirmed;
            prevFile.distance = Math.min(prevFile.distance, nextDist);
          }
        }

        queue.push({
          nodeId: caller.fromNodeId,
          distance: nextDist,
          confirmed: nextConfirmed,
          nodes: nextNodes,
          edgeKinds: nextKinds,
          statuses: nextStatuses,
        });
      }
    }

    // Compare structural dependency edges across base and head snapshots when both exist
    let addedEdges = 0;
    let removedEdges = 0;
    if (baseSnap && headSnap && baseSnap.id !== headSnap.id) {
      const baseSetRes = await pool.query<{ key: string }>(
        `SELECT (from_node_id || '->' || to_node_id || ':' || edge_kind) AS key FROM dependency_edges WHERE snapshot_id = $1::uuid`,
        [baseSnap.id],
      );
      const headSetRes = await pool.query<{ key: string }>(
        `SELECT (from_node_id || '->' || to_node_id || ':' || edge_kind) AS key FROM dependency_edges WHERE snapshot_id = $1::uuid`,
        [headSnap.id],
      );
      const baseSet = new Set(baseSetRes.rows.map((r: { key: string }) => r.key));
      const headSet = new Set(headSetRes.rows.map((r: { key: string }) => r.key));
      for (const k of headSet) if (!baseSet.has(k)) addedEdges += 1;
      for (const k of baseSet) if (!headSet.has(k)) removedEdges += 1;
    }

    const highlightNodeIds = Array.from(
      new Set([
        ...seedNodeIds,
        ...impactedSymbols.map((s) => s.nodeId),
      ]),
    );

    const summaryPayload = {
      changedFiles: diff.changedFiles,
      directlyModifiedSymbols,
      impactedSymbols,
      impactedFiles: Array.from(impactedFileMap.entries()).map(([filePath, meta]) => ({
        filePath,
        ...meta,
      })),
      edgeDiff: { addedEdges, removedEdges },
      highlightNodeIds,
    };

    const saved = await pool.query<{ id: string; created_at: Date }>(
      `
      INSERT INTO impact_analyses
        (repository_id, user_id, base_ref, head_ref, base_commit_sha, head_commit_sha, summary)
      VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7::jsonb)
      RETURNING id::text, created_at
      `,
      [
        repositoryId,
        userId,
        input.baseRef,
        input.headRef,
        diff.baseCommitSha,
        diff.headCommitSha,
        JSON.stringify(summaryPayload),
      ],
    );

    return {
      id: saved.rows[0]!.id,
      repositoryId,
      baseRef: input.baseRef,
      headRef: input.headRef,
      baseCommitSha: diff.baseCommitSha,
      headCommitSha: diff.headCommitSha,
      ...summaryPayload,
      createdAt: saved.rows[0]!.created_at.toISOString(),
    };
  }
}
