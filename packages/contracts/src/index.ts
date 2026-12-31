import { z } from "zod";

export const githubUrlSchema = z
  .string()
  .trim()
  .url()
  .refine(
    (val) => {
      try {
        const parsed = new URL(val);
        if (parsed.protocol !== "https:") return false;
        if (parsed.hostname.toLowerCase() !== "github.com") return false;
        const segments = parsed.pathname.replace(/\.git$/i, "").split("/").filter(Boolean);
        return segments.length === 2;
      } catch {
        return false;
      }
    },
    { message: "Must be a valid HTTPS GitHub repository URL (https://github.com/owner/repo)" },
  );

export const registerSchema = z.object({
  email: z.string().trim().email().max(254),
  name: z.string().trim().min(2).max(80),
  password: z.string().min(8).max(128),
});

export const loginSchema = z.object({
  email: z.string().trim().email().max(254),
  password: z.string().min(1).max(128),
});

export const importRepositorySchema = z.object({
  githubUrl: githubUrlSchema,
  branch: z.string().trim().min(1).max(120).optional(),
  commitSha: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{7,40}$/, "Invalid Git commit SHA")
    .optional(),
  isPrivate: z.boolean().optional().default(false),
  excludePatterns: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
});

export const reindexRepositorySchema = z.object({
  branch: z.string().trim().min(1).max(120).optional(),
  commitSha: z
    .string()
    .trim()
    .regex(/^[0-9a-fA-F]{7,40}$/)
    .optional(),
  forceFull: z.boolean().optional().default(false),
  excludePatterns: z.array(z.string().trim().min(1).max(120)).max(30).optional(),
});

export const graphQuerySchema = z.object({
  snapshotId: z.string().uuid().optional(),
  level: z.enum(["file", "symbol", "all"]).default("symbol"),
  language: z.string().trim().optional(),
  edgeKind: z.string().trim().optional(),
  status: z.enum(["resolved", "ambiguous", "unresolved"]).optional(),
  centerNodeId: z.string().trim().optional(),
  depth: z.coerce.number().int().min(1).max(5).default(2),
  search: z.string().trim().max(200).optional(),
  limit: z.coerce.number().int().min(10).max(1000).default(250),
});

export const searchQuerySchema = z.object({
  q: z.string().trim().min(1).max(500),
  snapshotId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(50).default(15),
});

export const chatMessageSchema = z.object({
  conversationId: z.string().uuid().optional(),
  snapshotId: z.string().uuid().optional(),
  question: z.string().trim().min(1).max(4000),
});

export const impactRequestSchema = z.object({
  baseRef: z.string().trim().min(1).max(120),
  headRef: z.string().trim().min(1).max(120),
  maxDepth: z.coerce.number().int().min(1).max(8).default(4),
});

export const updateProviderSettingsSchema = z.object({
  llmProvider: z.enum(["none", "openai", "anthropic", "google", "ollama"]).optional(),
  llmModel: z.string().trim().max(120).optional(),
  llmBaseUrl: z.string().trim().max(500).optional(),
  llmApiKey: z.string().trim().max(500).optional(),
  embeddingProvider: z
    .enum(["none", "openai", "google", "ollama", "sentence-transformers"])
    .optional(),
  embeddingModel: z.string().trim().max(120).optional(),
  embeddingBaseUrl: z.string().trim().max(500).optional(),
  embeddingApiKey: z.string().trim().max(500).optional(),
  githubToken: z.string().trim().max(500).optional(),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ImportRepositoryInput = z.infer<typeof importRepositorySchema>;
export type ReindexRepositoryInput = z.infer<typeof reindexRepositorySchema>;
export type GraphQueryInput = z.infer<typeof graphQuerySchema>;
export type SearchQueryInput = z.infer<typeof searchQuerySchema>;
export type ChatMessageInput = z.infer<typeof chatMessageSchema>;
export type ImpactRequestInput = z.infer<typeof impactRequestSchema>;
export type UpdateProviderSettingsInput = z.infer<typeof updateProviderSettingsSchema>;
