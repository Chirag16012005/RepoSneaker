import { validateEnv, parseCorsOrigins } from "./env.validation";

describe("env.validation", () => {
  it("applies safe defaults when variables are omitted", () => {
    const env = validateEnv({});
    expect(env.NODE_ENV).toBe("development");
    expect(env.API_PORT).toBe(4000);
    expect(env.API_PREFIX).toBe("api/v1");
    expect(env.CORS_ORIGIN).toBe("http://localhost:3000");
  });

  it("rejects invalid port numbers", () => {
    expect(() => validateEnv({ API_PORT: "99999" })).toThrow("API_PORT");
  });

  it("rejects invalid AI_SERVICE_URL", () => {
    expect(() => validateEnv({ AI_SERVICE_URL: "not-a-url" })).toThrow("AI_SERVICE_URL");
  });

  it("parses comma-separated CORS origins", () => {
    expect(parseCorsOrigins("http://localhost:3000, https://app.example.com ")).toEqual([
      "http://localhost:3000",
      "https://app.example.com",
    ]);
  });
});
