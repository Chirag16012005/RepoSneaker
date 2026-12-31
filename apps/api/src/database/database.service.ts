import { Injectable, Logger, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { createDb, createPool, type Database, runMigrations } from "@reposneaker/database";
import type { AppEnv } from "../config/env.validation";

type Pool = ReturnType<typeof createPool>;

@Injectable()
export class DatabaseService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(DatabaseService.name);
  private pool: Pool | null = null;
  private db: Database | null = null;
  private lastError: string | null = null;

  constructor(private readonly configService: ConfigService<AppEnv, true>) {}

  async onModuleInit(): Promise<void> {
    const url = this.configService.get("DATABASE_URL", { infer: true });
    if (!url) {
      this.lastError = "DATABASE_URL is not configured";
      return;
    }
    this.pool = createPool(url);
    this.db = createDb(this.pool);
    try {
      const applied = await runMigrations(this.pool);
      this.lastError = null;
      if (applied.length > 0) {
        this.logger.log(`Applied SQL migrations: ${applied.join(", ")}`);
      }
    } catch (err) {
      this.lastError = err instanceof Error ? err.message : String(err);
      this.logger.warn(`Database initialization deferred: ${this.lastError}`);
    }
  }

  async onModuleDestroy(): Promise<void> {
    if (this.pool) {
      await this.pool.end();
      this.pool = null;
      this.db = null;
    }
  }

  getPool(): Pool {
    if (!this.pool) {
      throw new Error(this.lastError ?? "PostgreSQL is not configured (DATABASE_URL missing)");
    }
    return this.pool;
  }

  getDb(): Database {
    if (!this.db) {
      throw new Error(this.lastError ?? "PostgreSQL is not configured (DATABASE_URL missing)");
    }
    return this.db;
  }

  async checkHealth(): Promise<{ status: "connected" | "unavailable"; detail?: string }> {
    if (!this.pool) {
      return { status: "unavailable", detail: this.lastError ?? "DATABASE_URL not set" };
    }
    try {
      await this.pool.query("SELECT 1");
      return { status: "connected" };
    } catch (err) {
      return {
        status: "unavailable",
        detail: err instanceof Error ? err.message : String(err),
      };
    }
  }
}
