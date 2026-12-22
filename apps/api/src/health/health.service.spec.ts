import { ConfigService } from "@nestjs/config";
import type { AppEnv } from "../config/env.validation";
import { HealthService } from "./health.service";

describe("HealthService", () => {
  it("returns ok status with expected service metadata", () => {
    const mockConfig = {
      get: jest.fn((key: keyof AppEnv) => (key === "NODE_ENV" ? "test" : undefined)),
    } as unknown as ConfigService<AppEnv, true>;

    const service = new HealthService(mockConfig);
    const result = service.getHealth();

    expect(result.status).toBe("ok");
    expect(result.service).toBe("reposneaker-api");
    expect(result.version).toBe("0.1.0");
    expect(result.environment).toBe("test");
    expect(typeof result.uptimeSeconds).toBe("number");
    expect(Number.isNaN(Date.parse(result.timestamp))).toBe(false);
  });
});
