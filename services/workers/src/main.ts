import { Queue, Worker } from "bullmq";
import IORedis from "ioredis";
import { createPool } from "@reposneaker/database";
import { getMonorepoRoot, loadRootEnv } from "./env";
import { type IndexingJobPayload, processIndexingJob } from "./indexing-pipeline";

export const INDEXING_QUEUE_NAME = "reposneaker-repo-indexing";

async function startWorker(): Promise<void> {
  const envFile = loadRootEnv();
  const databaseUrl = process.env.DATABASE_URL;
  if (!databaseUrl) {
    throw new Error(
      `DATABASE_URL is required for @reposneaker/workers (checked root .env${envFile ? `: ${envFile}` : ""})`,
    );
  }

  const queueDriver = (process.env.QUEUE_DRIVER ?? "bullmq").toLowerCase();
  if (queueDriver === "inline") {
    console.log(
      JSON.stringify({
        event: "worker_idle_inline_mode",
        message: "QUEUE_DRIVER=inline; API runs indexing jobs in-process. Worker exiting cleanly.",
      }),
    );
    return;
  }

  const redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:6379";
  const repoRoot = getMonorepoRoot();
  const pool = createPool(databaseUrl);
  const connection = new IORedis(redisUrl, {
    maxRetriesPerRequest: null,
    retryStrategy: (times) => Math.min(times * 500, 5000),
  });

  connection.on("error", (err) => {
    console.error(
      JSON.stringify({
        event: "redis_connection_error",
        error: err.message,
      }),
    );
  });

  const env = {
    workspaceRoot: process.env.REPO_WORKSPACE_ROOT ?? `${repoRoot}/.reposneaker-workspaces`,
    aiServiceUrl: process.env.AI_SERVICE_URL ?? "http://127.0.0.1:8001",
    aiInternalToken: process.env.AI_INTERNAL_TOKEN,
    maxFiles: Number(process.env.MAX_REPO_FILES ?? 10000),
    maxFileBytes: Number(process.env.MAX_FILE_BYTES ?? 524288),
    cloneTimeoutMs: Number(process.env.CLONE_TIMEOUT_MS ?? 120000),
  };

  const worker = new Worker<IndexingJobPayload>(
    INDEXING_QUEUE_NAME,
    async (job) => {
      const startedAt = Date.now();
      console.log(
        JSON.stringify({
          event: "job_started",
          jobId: job.id,
          repositoryId: job.data.repositoryId,
          attemptsMade: job.attemptsMade,
        }),
      );
      await processIndexingJob(pool, job.data, env);
      console.log(
        JSON.stringify({
          event: "job_duration",
          jobId: job.id,
          durationMs: Date.now() - startedAt,
        }),
      );
    },
    {
      connection,
      concurrency: 1,
      lockDuration: 180_000,
    },
  );

  worker.on("completed", (job) => {
    console.log(JSON.stringify({ event: "job_completed", jobId: job.id }));
  });
  worker.on("failed", (job, err) => {
    console.error(
      JSON.stringify({
        event: "job_failed",
        jobId: job?.id,
        error: err.message,
      }),
    );
  });
  worker.on("stalled", (jobId) => {
    console.warn(JSON.stringify({ event: "job_stalled", jobId }));
  });

  // Recover any DB jobs left in `queued` state with no matching BullMQ job
  const queue = new Queue<IndexingJobPayload>(INDEXING_QUEUE_NAME, { connection });
  try {
    const queuedRes = await pool.query<{
      id: string;
      repository_id: string;
      github_url: string;
      branch: string;
      commit_sha: string | null;
    }>(
      `
      SELECT j.id::text, j.repository_id::text, r.github_url, j.branch, j.commit_sha
      FROM indexing_jobs j
      JOIN repositories r ON r.id = j.repository_id
      WHERE j.stage = 'queued'
      ORDER BY j.created_at ASC
      LIMIT 25
      `,
    );
    for (const row of queuedRes.rows) {
      const existing = await queue.getJob(row.id);
      if (!existing) {
        await queue.add(
          "index-repository",
          {
            jobId: row.id,
            repositoryId: row.repository_id,
            githubUrl: row.github_url,
            branch: row.branch,
            commitSha: row.commit_sha ?? undefined,
          },
          { jobId: row.id, removeOnComplete: 50, removeOnFail: 50 },
        );
        console.log(
          JSON.stringify({
            event: "job_recovered_enqueued",
            jobId: row.id,
            repositoryId: row.repository_id,
          }),
        );
      }
    }
  } catch (err) {
    console.warn(
      JSON.stringify({
        event: "job_recovery_skipped",
        error: err instanceof Error ? err.message : String(err),
      }),
    );
  }

  const shutdown = async () => {
    await worker.close();
    await queue.close();
    await connection.quit();
    await pool.end();
    process.exit(0);
  };

  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());

  console.log(
    JSON.stringify({
      event: "worker_started",
      queue: INDEXING_QUEUE_NAME,
      envFile,
      aiServiceUrl: env.aiServiceUrl,
      workspaceRoot: env.workspaceRoot,
    }),
  );
}

if (require.main === module) {
  startWorker().catch((err) => {
    console.error("Worker fatal error:", err);
    process.exit(1);
  });
}
