import {
  BadRequestException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { ImportRepositoryInput, ReindexRepositoryInput } from "@reposneaker/contracts";
import {
  INDEXING_QUEUE_NAME,
  type IndexingJobPayload,
  parseGithubUrl,
  processIndexingJob,
  resolveSafeWorkspaceDir,
} from "@reposneaker/workers";
import { Queue } from "bullmq";
import { EventEmitter } from "events";
import * as fs from "fs";
import IORedis from "ioredis";
import type { AppEnv } from "../config/env.validation";
import { DatabaseService } from "../database/database.service";
import { SettingsService } from "../settings/settings.service";

@Injectable()
export class RepositoriesService implements OnModuleDestroy {
  private readonly logger = new Logger(RepositoriesService.name);
  private readonly progressEvents = new EventEmitter();
  private queue: Queue<IndexingJobPayload> | null = null;
  private redisConn: IORedis | null = null;

  constructor(
    private readonly dbService: DatabaseService,
    private readonly configService: ConfigService<AppEnv, true>,
    private readonly settingsService: SettingsService,
  ) {
    this.progressEvents.setMaxListeners(100);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.queue) {
      await this.queue.close();
      this.queue = null;
    }
    if (this.redisConn) {
      await this.redisConn.quit();
      this.redisConn = null;
    }
  }

  private getWorkerEnv() {
    return {
      workspaceRoot: this.configService.get("REPO_WORKSPACE_ROOT", { infer: true }),
      aiServiceUrl: this.configService.get("AI_SERVICE_URL", { infer: true }),
      aiInternalToken: this.configService.get("AI_INTERNAL_TOKEN", { infer: true }) || undefined,
      maxFiles: this.configService.get("MAX_REPO_FILES", { infer: true }),
      maxFileBytes: this.configService.get("MAX_FILE_BYTES", { infer: true }),
      cloneTimeoutMs: this.configService.get("CLONE_TIMEOUT_MS", { infer: true }),
    };
  }

  private async ensureBullQueue(): Promise<Queue<IndexingJobPayload> | null> {
    if (this.configService.get("QUEUE_DRIVER", { infer: true }) === "inline") {
      return null;
    }
    if (this.queue) {
      return this.queue;
    }
    const redisUrl = this.configService.get("REDIS_URL", { infer: true });
    try {
      const conn = new IORedis(redisUrl, {
        maxRetriesPerRequest: null,
        lazyConnect: true,
        connectTimeout: 2000,
      });
      await conn.connect();
      this.redisConn = conn;
      this.queue = new Queue<IndexingJobPayload>(INDEXING_QUEUE_NAME, { connection: conn });
      return this.queue;
    } catch (err) {
      this.logger.warn(
        `Redis unavailable (${err instanceof Error ? err.message : String(err)}); running indexing inline`,
      );
      return null;
    }
  }

  async checkRedisHealth(): Promise<{ status: "connected" | "inline" | "unavailable"; detail?: string }> {
    if (this.configService.get("QUEUE_DRIVER", { infer: true }) === "inline") {
      return { status: "inline", detail: "QUEUE_DRIVER=inline" };
    }
    try {
      const q = await this.ensureBullQueue();
      if (!q || !this.redisConn) {
        return { status: "unavailable", detail: "Redis unreachable (inline fallback active)" };
      }
      await this.redisConn.ping();
      return { status: "connected" };
    } catch (err) {
      return { status: "unavailable", detail: err instanceof Error ? err.message : String(err) };
    }
  }

  subscribeJobEvents(jobId: string, listener: (payload: unknown) => void): () => void {
    const channel = `job:${jobId}`;
    this.progressEvents.on(channel, listener);
    return () => this.progressEvents.off(channel, listener);
  }

  private async dispatchJob(payload: IndexingJobPayload): Promise<void> {
    const queue = await this.ensureBullQueue();
    if (queue) {
      await queue.add("index-repository", payload, {
        jobId: payload.jobId,
        removeOnComplete: 50,
        removeOnFail: 50,
      });
      return;
    }

    // Non-blocking inline execution when QUEUE_DRIVER=inline or Redis is unavailable locally
    const pool = this.dbService.getPool();
    const env = this.getWorkerEnv();
    setImmediate(() => {
      void processIndexingJob(pool, payload, env, (update) => {
        this.progressEvents.emit(`job:${payload.jobId}`, update);
      }).catch((err) => {
        this.logger.error(`Inline job ${payload.jobId} failed: ${err instanceof Error ? err.message : err}`);
      });
    });
  }

  async listForUser(userId: string) {
    const pool = this.dbService.getPool();
    const res = await pool.query(
      `
      SELECT
        r.id::text, r.owner_id::text AS "ownerId", r.github_url AS "githubUrl",
        r.full_name AS "fullName", r.default_branch AS "defaultBranch",
        r.is_private AS "isPrivate", r.latest_commit_sha AS "latestCommitSha",
        r.latest_snapshot_id::text AS "latestSnapshotId", r.status,
        r.primary_language AS "primaryLanguage",
        r.created_at AS "createdAt", r.updated_at AS "updatedAt",
        s.file_count AS "fileCount", s.symbol_count AS "symbolCount",
        s.edge_count AS "edgeCount", s.chunk_count AS "chunkCount",
        s.languages
      FROM repositories r
      LEFT JOIN repository_snapshots s ON s.id = r.latest_snapshot_id
      WHERE r.owner_id = $1::uuid
      ORDER BY r.updated_at DESC
      `,
      [userId],
    );
    return res.rows;
  }

  async assertOwnedRepository(userId: string, repositoryId: string) {
    const pool = this.dbService.getPool();
    const res = await pool.query<{
      id: string;
      owner_id: string;
      github_url: string;
      full_name: string;
      default_branch: string;
      is_private: boolean;
      latest_commit_sha: string | null;
      latest_snapshot_id: string | null;
      status: string;
      primary_language: string | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT * FROM repositories WHERE id = $1::uuid AND owner_id = $2::uuid LIMIT 1`,
      [repositoryId, userId],
    );
    const repo = res.rows[0];
    if (!repo) {
      throw new NotFoundException("Repository not found");
    }
    return repo;
  }

  async getDetails(userId: string, repositoryId: string) {
    const repo = await this.assertOwnedRepository(userId, repositoryId);
    const pool = this.dbService.getPool();

    const snapshots = await pool.query(
      `
      SELECT id::text, repository_id::text AS "repositoryId", commit_sha AS "commitSha",
             branch, status, file_count AS "fileCount", symbol_count AS "symbolCount",
             edge_count AS "edgeCount", chunk_count AS "chunkCount", languages,
             error_message AS "errorMessage", indexed_at AS "indexedAt", created_at AS "createdAt"
      FROM repository_snapshots
      WHERE repository_id = $1::uuid
      ORDER BY created_at DESC
      LIMIT 20
      `,
      [repositoryId],
    );

    const jobs = await pool.query(
      `
      SELECT id::text, repository_id::text AS "repositoryId", snapshot_id::text AS "snapshotId",
             commit_sha AS "commitSha", branch, stage, progress_percent AS "progressPercent",
             total_files AS "totalFiles", processed_files AS "processedFiles",
             message, incremental, error_message AS "errorMessage",
             created_at AS "createdAt", updated_at AS "updatedAt"
      FROM indexing_jobs
      WHERE repository_id = $1::uuid
      ORDER BY created_at DESC
      LIMIT 15
      `,
      [repositoryId],
    );

    return {
      repository: {
        id: repo.id,
        ownerId: repo.owner_id,
        githubUrl: repo.github_url,
        fullName: repo.full_name,
        defaultBranch: repo.default_branch,
        isPrivate: repo.is_private,
        latestCommitSha: repo.latest_commit_sha,
        latestSnapshotId: repo.latest_snapshot_id,
        status: repo.status,
        primaryLanguage: repo.primary_language,
        createdAt: repo.created_at.toISOString(),
        updatedAt: repo.updated_at.toISOString(),
      },
      snapshots: snapshots.rows,
      jobs: jobs.rows,
    };
  }

  async importRepository(userId: string, input: ImportRepositoryInput) {
    let parsed;
    try {
      parsed = parseGithubUrl(input.githubUrl);
    } catch (err) {
      throw new BadRequestException(err instanceof Error ? err.message : "Invalid GitHub URL");
    }

    const pool = this.dbService.getPool();
    const canonicalUrl = `https://github.com/${parsed.fullName}`;

    const repoRes = await pool.query<{ id: string; default_branch: string }>(
      `
      INSERT INTO repositories (owner_id, github_url, full_name, default_branch, is_private, status)
      VALUES ($1::uuid, $2, $3, $4, $5, 'indexing')
      ON CONFLICT (owner_id, github_url) DO UPDATE SET
        default_branch = COALESCE($4, repositories.default_branch),
        is_private = EXCLUDED.is_private,
        status = 'indexing',
        updated_at = NOW()
      RETURNING id::text, default_branch
      `,
      [userId, canonicalUrl, parsed.fullName, input.branch ?? "main", Boolean(input.isPrivate)],
    );
    const repoRow = repoRes.rows[0]!;

    const jobRes = await pool.query<{ id: string }>(
      `
      INSERT INTO indexing_jobs (repository_id, requested_by, commit_sha, branch, stage, progress_percent, message)
      VALUES ($1::uuid, $2::uuid, $3, $4, 'queued', 0, 'Queued for cloning and C++ Tree-sitter indexing')
      RETURNING id::text
      `,
      [repoRow.id, userId, input.commitSha ?? null, input.branch ?? repoRow.default_branch],
    );
    const jobId = jobRes.rows[0]!.id;

    const creds = await this.settingsService.resolveDecryptedForUser(userId);
    await this.dispatchJob({
      jobId,
      repositoryId: repoRow.id,
      githubUrl: canonicalUrl,
      branch: input.branch,
      commitSha: input.commitSha,
      excludePatterns: input.excludePatterns,
      githubToken: creds.githubToken,
      embeddingConfig:
        creds.embeddingConfig.provider !== "none" ? creds.embeddingConfig : undefined,
    });

    const details = await this.getDetails(userId, repoRow.id);
    const job = await this.getJob(userId, repoRow.id, jobId);
    return { ...details, job };
  }

  async reindexRepository(userId: string, repositoryId: string, input: ReindexRepositoryInput) {
    const repo = await this.assertOwnedRepository(userId, repositoryId);
    const pool = this.dbService.getPool();
    const branch = input.branch ?? repo.default_branch;

    const jobRes = await pool.query<{ id: string }>(
      `
      INSERT INTO indexing_jobs (repository_id, requested_by, commit_sha, branch, stage, progress_percent, message)
      VALUES ($1::uuid, $2::uuid, $3, $4, 'queued', 0, 'Queued for incremental re-indexing')
      RETURNING id::text
      `,
      [repositoryId, userId, input.commitSha ?? null, branch],
    );
    const jobId = jobRes.rows[0]!.id;

    const creds = await this.settingsService.resolveDecryptedForUser(userId);
    await this.dispatchJob({
      jobId,
      repositoryId,
      githubUrl: repo.github_url,
      branch,
      commitSha: input.commitSha,
      forceFull: input.forceFull,
      excludePatterns: input.excludePatterns,
      githubToken: creds.githubToken,
      embeddingConfig:
        creds.embeddingConfig.provider !== "none" ? creds.embeddingConfig : undefined,
    });

    return this.getJob(userId, repositoryId, jobId);
  }

  async triggerWebhookReindex(repoFullName: string, branch: string, commitSha: string) {
    const pool = this.dbService.getPool();
    const res = await pool.query<{ id: string; owner_id: string; github_url: string }>(
      `SELECT id::text, owner_id::text, github_url FROM repositories WHERE lower(full_name) = lower($1)`,
      [repoFullName],
    );
    const triggered: string[] = [];
    for (const row of res.rows) {
      const jobRes = await pool.query<{ id: string }>(
        `
        INSERT INTO indexing_jobs (repository_id, requested_by, commit_sha, branch, stage, progress_percent, incremental, message)
        VALUES ($1::uuid, $2::uuid, $3, $4, 'queued', 0, TRUE, 'Triggered by GitHub push webhook')
        RETURNING id::text
        `,
        [row.id, row.owner_id, commitSha, branch],
      );
      const jobId = jobRes.rows[0]!.id;
      const creds = await this.settingsService.resolveDecryptedForUser(row.owner_id);
      await this.dispatchJob({
        jobId,
        repositoryId: row.id,
        githubUrl: row.github_url,
        branch,
        commitSha,
        githubToken: creds.githubToken,
        embeddingConfig:
          creds.embeddingConfig.provider !== "none" ? creds.embeddingConfig : undefined,
      });
      triggered.push(jobId);
    }
    return triggered;
  }

  async getJob(userId: string, repositoryId: string, jobId: string) {
    await this.assertOwnedRepository(userId, repositoryId);
    const pool = this.dbService.getPool();
    const res = await pool.query(
      `
      SELECT id::text, repository_id::text AS "repositoryId", snapshot_id::text AS "snapshotId",
             commit_sha AS "commitSha", branch, stage, progress_percent AS "progressPercent",
             total_files AS "totalFiles", processed_files AS "processedFiles",
             message, incremental, error_message AS "errorMessage",
             created_at AS "createdAt", updated_at AS "updatedAt"
      FROM indexing_jobs
      WHERE id = $1::uuid AND repository_id = $2::uuid
      LIMIT 1
      `,
      [jobId, repositoryId],
    );
    if (!res.rows[0]) {
      throw new NotFoundException("Indexing job not found");
    }
    return res.rows[0];
  }

  async deleteRepository(userId: string, repositoryId: string) {
    await this.assertOwnedRepository(userId, repositoryId);
    const pool = this.dbService.getPool();
    await pool.query(`DELETE FROM repositories WHERE id = $1::uuid AND owner_id = $2::uuid`, [
      repositoryId,
      userId,
    ]);
    try {
      const workspaceDir = resolveSafeWorkspaceDir(
        this.configService.get("REPO_WORKSPACE_ROOT", { infer: true }),
        repositoryId,
      );
      fs.rmSync(workspaceDir, { recursive: true, force: true });
    } catch {
      // Ignore cleanup errors if directory never existed
    }
    return { deleted: true, id: repositoryId };
  }
}
