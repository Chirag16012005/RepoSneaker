import { z } from "zod";

export const envSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  API_PORT: z.coerce.number().int().min(1).max(65535).default(4000),
  API_PREFIX: z.string().trim().min(1).default("api/v1"),
  CORS_ORIGIN: z.string().trim().min(1).default("http://localhost:3000"),
  LOG_LEVEL: z.enum(["debug", "info", "warn", "error"]).default("info"),
  AI_SERVICE_URL: z.string().url().default("http://127.0.0.1:8001"),
  AI_INTERNAL_TOKEN: z.string().default(""),

  DATABASE_URL: z.string().default(""),
  REDIS_URL: z.string().default("redis://127.0.0.1:6379"),
  QUEUE_DRIVER: z.enum(["bullmq", "inline"]).default("bullmq"),

  JWT_SECRET: z.string().min(16).default("dev_only_jwt_secret_change_me_at_least_32_chars"),
  JWT_EXPIRES_IN: z.string().default("7d"),
  SETTINGS_ENCRYPTION_KEY: z
    .string()
    .min(16)
    .default("dev_only_32_byte_encryption_key_change_me"),

  REPO_WORKSPACE_ROOT: z.string().default("./.reposneaker-workspaces"),
  MAX_REPO_FILES: z.coerce.number().int().min(10).max(100000).default(10000),
  MAX_FILE_BYTES: z.coerce.number().int().min(1024).max(10485760).default(524288),
  CLONE_TIMEOUT_MS: z.coerce.number().int().min(5000).max(600000).default(120000),

  RATE_LIMIT_TTL_SECONDS: z.coerce.number().int().min(1).max(3600).default(60),
  RATE_LIMIT_MAX_REQUESTS: z.coerce.number().int().min(10).max(10000).default(120),

  GITHUB_DEFAULT_TOKEN: z.string().default(""),
  GITHUB_WEBHOOK_SECRET: z.string().default(""),
}).superRefine((env, ctx) => {
  if (env.NODE_ENV !== "production") return;

  const requiredSecrets = [
    "JWT_SECRET",
    "SETTINGS_ENCRYPTION_KEY",
    "AI_INTERNAL_TOKEN",
  ] as const;

  for (const key of requiredSecrets) {
    const value = env[key].trim();

    if (value.length < 32 || value.startsWith("dev_only_")) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: [key],
        message: "A strong production secret is required",
      });
    }
  }

  if (!env.DATABASE_URL.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["DATABASE_URL"],
      message: "DATABASE_URL is required in production",
    });
  }

  if (env.QUEUE_DRIVER === "bullmq" && !env.REDIS_URL.trim()) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["REDIS_URL"],
      message: "REDIS_URL is required for BullMQ",
    });
  }
});
export type AppEnv = z.infer<typeof envSchema>;

export function validateEnv(config: Record<string, unknown>): AppEnv {
  const parsed = envSchema.safeParse(config);
  if (!parsed.success) {
    const details = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${details}`);
  }
  return parsed.data;
}

export function parseCorsOrigins(raw: string): string[] {
  return raw
    .split(",")
    .map((origin) => origin.trim())
    .filter(Boolean);
}
