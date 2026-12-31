import * as crypto from "crypto";
import * as fs from "fs";
import * as path from "path";
import { type createPool } from "@reposneaker/database";
import { indexRepositoryWithEngine } from "@reposneaker/code-engine-sdk";
import type { IndexingStage } from "@reposneaker/shared-types";
import { cloneOrFetchAndCheckout, parseGithubUrl, runGit } from "./git-safety";

type Pool = ReturnType<typeof createPool>;

export interface IndexingJobPayload {
  jobId: string;
  repositoryId: string;
  githubUrl: string;
  branch?: string;
  commitSha?: string;
  forceFull?: boolean;
  excludePatterns?: string[];
  githubToken?: string;
  embeddingConfig?: {
    provider?: string;
    model?: string;
    base_url?: string;
    api_key?: string;
  };
}

export interface IndexingRuntimeEnv {
  workspaceRoot: string;
  aiServiceUrl: string;
  aiInternalToken?: string;
  maxFiles: number;
  maxFileBytes: number;
  cloneTimeoutMs: number;
}

export type ProgressHook = (update: {
  jobId: string;
  repositoryId: string;
  stage: IndexingStage;
  progressPercent: number;
  message: string;
  totalFiles?: number;
  processedFiles?: number;
  snapshotId?: string;
  commitSha?: string;
}) => void | Promise<void>;

async function updateJobProgress(
  pool: Pool,
  payload: IndexingJobPayload,
  stage: IndexingStage,
  progressPercent: number,
  message: string,
  extra?: {
    totalFiles?: number;
    processedFiles?: number;
    snapshotId?: string;
    commitSha?: string;
    errorMessage?: string;
  },
  hook?: ProgressHook,
): Promise<void> {
  await pool.query(
    `
    UPDATE indexing_jobs
    SET stage = $2,
        progress_percent = $3,
        message = $4,
        total_files = COALESCE($5, total_files),
        processed_files = COALESCE($6, processed_files),
        snapshot_id = COALESCE($7::uuid, snapshot_id),
        commit_sha = COALESCE($8, commit_sha),
        error_message = COALESCE($9, error_message),
        started_at = COALESCE(started_at, NOW()),
        finished_at = CASE WHEN $2 IN ('completed', 'failed') THEN NOW() ELSE finished_at END,
        updated_at = NOW()
    WHERE id = $1::uuid
    `,
    [
      payload.jobId,
      stage,
      progressPercent,
      message,
      extra?.totalFiles ?? null,
      extra?.processedFiles ?? null,
      extra?.snapshotId ?? null,
      extra?.commitSha ?? null,
      extra?.errorMessage ?? null,
    ],
  );
  if (hook) {
    await hook({
      jobId: payload.jobId,
      repositoryId: payload.repositoryId,
      stage,
      progressPercent,
      message,
      totalFiles: extra?.totalFiles,
      processedFiles: extra?.processedFiles,
      snapshotId: extra?.snapshotId,
      commitSha: extra?.commitSha,
    });
  }
}

export async function processIndexingJob(
  pool: Pool,
  payload: IndexingJobPayload,
  env: IndexingRuntimeEnv,
  hook?: ProgressHook,
): Promise<{ snapshotId: string; commitSha: string; skippedReindex: boolean }> {
  try {
    const parsedRepo = parseGithubUrl(payload.githubUrl);

    await pool.query(
      `UPDATE repositories SET status = 'indexing', updated_at = NOW() WHERE id = $1::uuid`,
      [payload.repositoryId],
    );

    await updateJobProgress(
      pool,
      payload,
      "cloning",
      10,
      `Cloning/fetching ${parsedRepo.fullName}...`,
      undefined,
      hook,
    );

    const checkout = await cloneOrFetchAndCheckout({
      workspaceRoot: env.workspaceRoot,
      repositoryId: payload.repositoryId,
      cloneUrl: parsedRepo.cloneUrl,
      branch: payload.branch,
      commitSha: payload.commitSha,
      githubToken: payload.githubToken,
      timeoutMs: env.cloneTimeoutMs,
    });

    // Check whether this exact commit SHA is already indexed
    if (!payload.forceFull) {
      const existing = await pool.query<{ id: string; file_count: number }>(
        `
        SELECT id::text, file_count
        FROM repository_snapshots
        WHERE repository_id = $1::uuid AND commit_sha = $2 AND status = 'ready'
        LIMIT 1
        `,
        [payload.repositoryId, checkout.commitSha],
      );
      const foundSnap = existing.rows[0];
      if (foundSnap) {
        await pool.query(
          `
          UPDATE repositories
          SET latest_commit_sha = $2,
              latest_snapshot_id = $3::uuid,
              default_branch = $4,
              status = 'ready',
              updated_at = NOW()
          WHERE id = $1::uuid
          `,
          [payload.repositoryId, checkout.commitSha, foundSnap.id, checkout.branch],
        );
        await updateJobProgress(
          pool,
          payload,
          "completed",
          100,
          `Commit ${checkout.commitSha.slice(0, 8)} already indexed; reused existing snapshot.`,
          {
            snapshotId: foundSnap.id,
            commitSha: checkout.commitSha,
            totalFiles: foundSnap.file_count,
            processedFiles: foundSnap.file_count,
          },
          hook,
        );
        return { snapshotId: foundSnap.id, commitSha: checkout.commitSha, skippedReindex: true };
      }
    }

    // Check previous ready snapshot for incremental change awareness
    const prevRes = await pool.query<{ id: string; commit_sha: string }>(
      `
      SELECT id::text, commit_sha
      FROM repository_snapshots
      WHERE repository_id = $1::uuid AND status = 'ready'
      ORDER BY created_at DESC
      LIMIT 1
      `,
      [payload.repositoryId],
    );
    const prevSnap = prevRes.rows[0];
    let changedFileCount: number | null = null;
    if (prevSnap && prevSnap.commit_sha !== checkout.commitSha) {
      try {
        const diffOut = await runGit(checkout.workspaceDir, [
          "diff",
          "--name-only",
          prevSnap.commit_sha,
          checkout.commitSha,
        ]);
        const changedList = diffOut.split(/\r?\n/).filter(Boolean);
        changedFileCount = changedList.length;
        await pool.query(`UPDATE indexing_jobs SET incremental = TRUE WHERE id = $1::uuid`, [
          payload.jobId,
        ]);
      } catch {
        changedFileCount = null;
      }
    }

    await updateJobProgress(
      pool,
      payload,
      "parsing",
      30,
      changedFileCount !== null
        ? `Running C++20 Tree-sitter engine (${changedFileCount} changed files since ${prevSnap?.commit_sha.slice(0, 7)})...`
        : "Running C++20 Tree-sitter engine across repository files...",
      { commitSha: checkout.commitSha },
      hook,
    );

    const { result: engineResult, mode } = await indexRepositoryWithEngine(checkout.workspaceDir, {
      exclusions: payload.excludePatterns,
      maxFileBytes: env.maxFileBytes,
      maxFiles: env.maxFiles,
    });

    const totalFiles = engineResult.files.length;
    await updateJobProgress(
      pool,
      payload,
      "graphing",
      55,
      `Extracted ${totalFiles} files via ${mode.toUpperCase()} (${engineResult.edges.length} graph edges).`,
      { totalFiles, processedFiles: totalFiles, commitSha: checkout.commitSha },
      hook,
    );

    // Language breakdown & totals
    const languages: Record<string, number> = {};
    let symbolCount = 0;
    let chunkCount = 0;
    for (const file of engineResult.files) {
      languages[file.language] = (languages[file.language] ?? 0) + 1;
      symbolCount += file.symbols.length;
      chunkCount += file.chunks.length;
    }

    const primaryLanguage =
      Object.entries(languages).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null;

    await updateJobProgress(
      pool,
      payload,
      "persisting",
      72,
      `Persisting ${symbolCount} symbols, ${chunkCount} chunks, and ${engineResult.edges.length} edges to PostgreSQL...`,
      { totalFiles, processedFiles: totalFiles, commitSha: checkout.commitSha },
      hook,
    );

    const client = await pool.connect();
    let snapshotId = "";
    try {
      await client.query("BEGIN");

      // Upsert snapshot row (replace if forceFull re-index on same commit)
      await client.query(
        `DELETE FROM repository_snapshots WHERE repository_id = $1::uuid AND commit_sha = $2`,
        [payload.repositoryId, checkout.commitSha],
      );
      const snapInsert = await client.query<{ id: string }>(
        `
        INSERT INTO repository_snapshots
          (repository_id, commit_sha, branch, status, file_count, symbol_count, edge_count, chunk_count, languages)
        VALUES ($1::uuid, $2, $3, 'indexing', $4, $5, $6, $7, $8::jsonb)
        RETURNING id::text
        `,
        [
          payload.repositoryId,
          checkout.commitSha,
          checkout.branch,
          totalFiles,
          symbolCount,
          engineResult.edges.length,
          chunkCount,
          JSON.stringify(languages),
        ],
      );
      snapshotId = snapInsert.rows[0]!.id;

      // Persist files, symbols, chunks
      for (const file of engineResult.files) {
        const absFilePath = path.resolve(checkout.workspaceDir, file.path);
        const relCheck = path.relative(checkout.workspaceDir, absFilePath);
        if (relCheck.startsWith("..") || path.isAbsolute(relCheck)) {
          continue;
        }
        const rawContent = fs.existsSync(absFilePath) ? fs.readFileSync(absFilePath, "utf8") : "";

        const fileRes = await client.query<{ id: string }>(
          `
          INSERT INTO indexed_files
            (snapshot_id, repository_id, path, language, content_sha256, byte_size, line_count, has_parse_errors, content)
          VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9)
          RETURNING id::text
          `,
          [
            snapshotId,
            payload.repositoryId,
            file.path,
            file.language,
            file.contentSha256,
            file.byteSize,
            file.lineCount,
            file.hasErrors,
            rawContent,
          ],
        );
        const fileId = fileRes.rows[0]!.id;

        for (const sym of file.symbols) {
          await client.query(
            `
            INSERT INTO symbols
              (snapshot_id, repository_id, file_id, stable_id, file_path, name, qualified_name, scope, kind, language, signature, start_line, start_column, start_byte, end_line, end_column, end_byte)
            VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17)
            ON CONFLICT (snapshot_id, stable_id) DO NOTHING
            `,
            [
              snapshotId,
              payload.repositoryId,
              fileId,
              sym.id,
              file.path,
              sym.name,
              sym.qualifiedName || sym.name,
              sym.scope || "",
              sym.kind,
              file.language,
              sym.signature,
              sym.start.line,
              sym.start.column,
              sym.start.byteOffset,
              sym.end.line,
              sym.end.column,
              sym.end.byteOffset,
            ],
          );
        }

        for (const ch of file.chunks) {
          const chunkSha = crypto.createHash("sha256").update(ch.text).digest("hex");
          const tokenEst = Math.max(1, Math.ceil(ch.text.length / 4));
          await client.query(
            `
            INSERT INTO code_chunks
              (snapshot_id, repository_id, file_id, file_path, language, symbol_id, symbol_name, symbol_kind, chunk_index, start_line, end_line, start_byte, end_byte, content, content_sha256, token_estimate)
            VALUES ($1::uuid, $2::uuid, $3::uuid, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16)
            `,
            [
              snapshotId,
              payload.repositoryId,
              fileId,
              file.path,
              file.language,
              ch.symbolId ?? null,
              ch.symbolName ?? null,
              ch.symbolKind ?? null,
              ch.chunkIndex,
              ch.start.line,
              ch.end.line,
              ch.start.byteOffset,
              ch.end.byteOffset,
              ch.text,
              chunkSha,
              tokenEst,
            ],
          );
        }
      }

      // Persist graph edges
      const nodeMap = new Map(engineResult.nodes.map((n) => [n.id, n]));
      for (const edge of engineResult.edges) {
        const fromNode = nodeMap.get(edge.from);
        const toNode = nodeMap.get(edge.to);
        await client.query(
          `
          INSERT INTO dependency_edges
            (snapshot_id, repository_id, from_node_id, from_kind, from_label, from_file, to_node_id, to_kind, to_label, to_file, edge_kind, status, reference_text, line)
          VALUES ($1::uuid, $2::uuid, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
          `,
          [
            snapshotId,
            payload.repositoryId,
            edge.from,
            fromNode?.kind ?? "file",
            fromNode?.label ?? edge.from,
            fromNode?.file ?? "",
            edge.to,
            toNode?.kind ?? edge.status,
            toNode?.label ?? edge.reference ?? edge.to,
            toNode?.file ?? null,
            edge.kind,
            edge.status,
            edge.reference,
            edge.line ?? null,
          ],
        );
      }

      await client.query(
        `
        UPDATE repository_snapshots
        SET status = 'ready', indexed_at = NOW()
        WHERE id = $1::uuid
        `,
        [snapshotId],
      );

      await client.query(
        `
        UPDATE repositories
        SET latest_commit_sha = $2,
            latest_snapshot_id = $3::uuid,
            default_branch = $4,
            primary_language = COALESCE($5, primary_language),
            status = 'ready',
            updated_at = NOW()
        WHERE id = $1::uuid
        `,
        [payload.repositoryId, checkout.commitSha, snapshotId, checkout.branch, primaryLanguage],
      );

      await client.query("COMMIT");
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }

    // Trigger batched pgvector embeddings via ai-service (non-fatal if provider unconfigured)
    await updateJobProgress(
      pool,
      payload,
      "embedding",
      88,
      "Generating vector embeddings (with SHA-256 deduplication cache)...",
      { snapshotId, commitSha: checkout.commitSha, totalFiles, processedFiles: totalFiles },
      hook,
    );

    let embedNote = "Embeddings skipped (unconfigured)";
    try {
      const headers: Record<string, string> = { "Content-Type": "application/json" };
      if (env.aiInternalToken) {
        headers["x-internal-token"] = env.aiInternalToken;
      }
      const resp = await fetch(`${env.aiServiceUrl.replace(/\/+$/, "")}/embeddings/snapshot`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          repository_id: payload.repositoryId,
          snapshot_id: snapshotId,
          embedding_config: payload.embeddingConfig,
        }),
      });
      if (resp.ok) {
        const embedRes = (await resp.json()) as {
          status?: string;
          embedded?: number;
          cached?: number;
          reason?: string;
        };
        if (embedRes.status === "ok") {
          embedNote = `Embedded ${embedRes.embedded ?? 0} chunks (${embedRes.cached ?? 0} cache hits)`;
        } else if (embedRes.reason) {
          embedNote = `Embeddings skipped (${embedRes.reason})`;
        }
      }
    } catch (err) {
      embedNote = `Embedding call skipped (${err instanceof Error ? err.message : "ai-service unreachable"})`;
    }

    await updateJobProgress(
      pool,
      payload,
      "completed",
      100,
      `Indexed ${totalFiles} files, ${symbolCount} symbols, ${engineResult.edges.length} edges. ${embedNote}.`,
      { snapshotId, commitSha: checkout.commitSha, totalFiles, processedFiles: totalFiles },
      hook,
    );

    return { snapshotId, commitSha: checkout.commitSha, skippedReindex: false };
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown indexing failure";
    await pool.query(
      `UPDATE repositories SET status = 'failed', updated_at = NOW() WHERE id = $1::uuid`,
      [payload.repositoryId],
    );
    await updateJobProgress(
      pool,
      payload,
      "failed",
      0,
      `Indexing failed: ${message}`,
      { errorMessage: message },
      hook,
    );
    throw err;
  }
}
