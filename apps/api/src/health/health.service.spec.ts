import { ConfigService } from "@nestjs/config";
import type { AppEnv } from "../config/env.validation";
import type { DatabaseService } from "../database/database.service";
import type { RepositoriesService } from "../repositories/repositories.service";
import { HealthService } from "./health.service";

describe("HealthService", () => {
  it("returns ok status with expected service metadata", async () => {
    const mockConfig = {
      get: jest.fn((key: keyof AppEnv) => {
        if (key === "NODE_ENV") return "test";
        if (key === "AI_SERVICE_URL") return "http://127.0.0.1:65530";
        if (key === "DATABASE_URL") return "";
        return undefined;
      }),
    } as unknown as ConfigService<AppEnv, true>;

    const mockDb = {
      checkHealth: jest.fn().mockResolvedValue({ status: "unavailable", detail: "not set" }),
    } as unknown as DatabaseService;

    const mockRepos = {
      checkRedisHealth: jest.fn().mockResolvedValue({ status: "inline" }),
    } as unknown as RepositoriesService;

    const service = new HealthService(mockConfig, mockDb, mockRepos);
    const result = await service.getHealth();

    expect(result.status).toBe("ok");
    expect(result.service).toBe("reposneaker-api");
    expect(result.version).toBe("0.1.0");
    expect(result.environment).toBe("test");
    expect(typeof result.uptimeSeconds).toBe("number");
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
    expect(result.dependencies.database.status).toBe("unavailable");
  });
});
