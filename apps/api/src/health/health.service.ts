import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { getCodeEngineStatus } from "@reposneaker/code-engine-sdk";
import type { AppEnv } from "../config/env.validation";
import { DatabaseService } from "../database/database.service";
import { RepositoriesService } from "../repositories/repositories.service";

@Injectable()
export class HealthService {
  constructor(
    private readonly configService: ConfigService<AppEnv, true>,
    private readonly dbService: DatabaseService,
    private readonly repositoriesService: RepositoriesService,
  ) {}

  async getHealth() {
    const db = await this.dbService.checkHealth();
    const redis = await this.repositoriesService.checkRedisHealth();
    const codeEngine = getCodeEngineStatus();

    let aiService: { status: "connected" | "unavailable"; detail?: string } = {
      status: "unavailable",
    };
    const aiUrl = this.configService.get("AI_SERVICE_URL", { infer: true }).replace(/\/+$/, "");
    const timeoutMs = Number(process.env.HEALTH_CHECK_TIMEOUT_MS ?? 5000);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const resp = await fetch(`${aiUrl}/health`, { signal: controller.signal });
      aiService = resp.ok ? { status: "connected" } : { status: "unavailable", detail: `HTTP ${resp.status}` };
    } catch (err) {
      aiService = { status: "unavailable", detail: err instanceof Error ? err.message : "unreachable" };
    } finally {
      clearTimeout(timer);
    }

    const overallStatus =
      db.status === "connected" || !this.configService.get("DATABASE_URL", { infer: true })
        ? "ok"
        : "degraded";

    return {
      status: overallStatus,
      service: "reposneaker-api",
      version: "0.1.0",
      environment: this.configService.get("NODE_ENV", { infer: true }),
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
      dependencies: {
        database: db,
        redis,
        aiService,
        codeEngine,
      },
    };
  }
}
