import {
  boolean,
  customType,
  index,
  integer,
  jsonb,
  pgTable,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const tsvector = customType<{ data: string }>({
  dataType() {
    return "tsvector";
  },
});

const pgVector = customType<{ data: number[]; driverData: string }>({
  dataType() {
    return "vector";
  },
  toDriver(value: number[]): string {
    return `[${value.join(",")}]`;
  },
  fromDriver(value: string): number[] {
    return value
      .replace(/^\[|\]$/g, "")
      .split(",")
      .filter(Boolean)
      .map(Number);
  },
});

export const users = pgTable(
  "users",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    email: text("email").notNull(),
    name: text("name").notNull(),
    passwordHash: text("password_hash").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("users_email_idx").on(table.email)],
);

export const userProviderSettings = pgTable(
  "user_provider_settings",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    llmProvider: text("llm_provider").notNull().default("none"),
    llmModel: text("llm_model").notNull().default(""),
    llmBaseUrl: text("llm_base_url").notNull().default(""),
    encryptedLlmApiKey: text("encrypted_llm_api_key"),
    embeddingProvider: text("embedding_provider").notNull().default("none"),
    embeddingModel: text("embedding_model").notNull().default(""),
    embeddingBaseUrl: text("embedding_base_url").notNull().default(""),
    encryptedEmbeddingApiKey: text("encrypted_embedding_api_key"),
    encryptedGithubToken: text("encrypted_github_token"),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("user_provider_settings_user_idx").on(table.userId)],
);

export const repositories = pgTable(
  "repositories",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    ownerId: uuid("owner_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    githubUrl: text("github_url").notNull(),
    fullName: text("full_name").notNull(),
    defaultBranch: text("default_branch").notNull().default("main"),
    isPrivate: boolean("is_private").notNull().default(false),
    latestCommitSha: text("latest_commit_sha"),
    latestSnapshotId: uuid("latest_snapshot_id"),
    status: text("status").notNull().default("pending"),
    primaryLanguage: text("primary_language"),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("repositories_owner_url_idx").on(table.ownerId, table.githubUrl),
    index("repositories_owner_idx").on(table.ownerId),
  ],
);

export const repositorySnapshots = pgTable(
  "repository_snapshots",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    commitSha: text("commit_sha").notNull(),
    branch: text("branch").notNull().default("main"),
    status: text("status").notNull().default("queued"),
    fileCount: integer("file_count").notNull().default(0),
    symbolCount: integer("symbol_count").notNull().default(0),
    edgeCount: integer("edge_count").notNull().default(0),
    chunkCount: integer("chunk_count").notNull().default(0),
    languages: jsonb("languages").$type<Record<string, number>>().notNull().default({}),
    errorMessage: text("error_message"),
    indexedAt: timestamp("indexed_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [
    uniqueIndex("snapshots_repo_commit_idx").on(table.repositoryId, table.commitSha),
    index("snapshots_repo_idx").on(table.repositoryId),
  ],
);

export const indexingJobs = pgTable(
  "indexing_jobs",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    snapshotId: uuid("snapshot_id").references(() => repositorySnapshots.id, {
      onDelete: "set null",
    }),
    requestedBy: uuid("requested_by")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    commitSha: text("commit_sha"),
    branch: text("branch").notNull().default("main"),
    stage: text("stage").notNull().default("queued"),
    progressPercent: integer("progress_percent").notNull().default(0),
    totalFiles: integer("total_files").notNull().default(0),
    processedFiles: integer("processed_files").notNull().default(0),
    message: text("message").notNull().default("Queued for indexing"),
    incremental: boolean("incremental").notNull().default(false),
    errorMessage: text("error_message"),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("indexing_jobs_repo_idx").on(table.repositoryId, table.createdAt)],
);

export const indexedFiles = pgTable(
  "indexed_files",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => repositorySnapshots.id, { onDelete: "cascade" }),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    language: text("language").notNull(),
    contentSha256: text("content_sha256").notNull(),
    byteSize: integer("byte_size").notNull(),
    lineCount: integer("line_count").notNull(),
    hasParseErrors: boolean("has_parse_errors").notNull().default(false),
    content: text("content").notNull(),
  },
  (table) => [
    uniqueIndex("indexed_files_snapshot_path_idx").on(table.snapshotId, table.path),
    index("indexed_files_repo_idx").on(table.repositoryId),
  ],
);

export const symbols = pgTable(
  "symbols",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => repositorySnapshots.id, { onDelete: "cascade" }),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    fileId: uuid("file_id")
      .notNull()
      .references(() => indexedFiles.id, { onDelete: "cascade" }),
    stableId: text("stable_id").notNull(),
    filePath: text("file_path").notNull(),
    name: text("name").notNull(),
    qualifiedName: text("qualified_name").notNull(),
    scope: text("scope").notNull().default(""),
    kind: text("kind").notNull(),
    language: text("language").notNull(),
    signature: text("signature").notNull().default(""),
    startLine: integer("start_line").notNull(),
    startColumn: integer("start_column").notNull(),
    startByte: integer("start_byte").notNull(),
    endLine: integer("end_line").notNull(),
    endColumn: integer("end_column").notNull(),
    endByte: integer("end_byte").notNull(),
  },
  (table) => [
    index("symbols_snapshot_name_idx").on(table.snapshotId, table.name),
    index("symbols_snapshot_file_idx").on(table.snapshotId, table.filePath),
    uniqueIndex("symbols_snapshot_stable_idx").on(table.snapshotId, table.stableId),
  ],
);

export const dependencyEdges = pgTable(
  "dependency_edges",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => repositorySnapshots.id, { onDelete: "cascade" }),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    fromNodeId: text("from_node_id").notNull(),
    fromKind: text("from_kind").notNull(),
    fromLabel: text("from_label").notNull(),
    fromFile: text("from_file").notNull(),
    toNodeId: text("to_node_id").notNull(),
    toKind: text("to_kind").notNull(),
    toLabel: text("to_label").notNull(),
    toFile: text("to_file"),
    edgeKind: text("edge_kind").notNull(),
    status: text("status").notNull(),
    referenceText: text("reference_text").notNull().default(""),
    line: integer("line"),
  },
  (table) => [
    index("dependency_edges_from_idx").on(table.snapshotId, table.fromNodeId),
    index("dependency_edges_to_idx").on(table.snapshotId, table.toNodeId),
    index("dependency_edges_kind_status_idx").on(table.snapshotId, table.edgeKind, table.status),
  ],
);

export const codeChunks = pgTable(
  "code_chunks",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => repositorySnapshots.id, { onDelete: "cascade" }),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    fileId: uuid("file_id")
      .notNull()
      .references(() => indexedFiles.id, { onDelete: "cascade" }),
    filePath: text("file_path").notNull(),
    language: text("language").notNull(),
    symbolId: text("symbol_id"),
    symbolName: text("symbol_name"),
    symbolKind: text("symbol_kind"),
    chunkIndex: integer("chunk_index").notNull(),
    startLine: integer("start_line").notNull(),
    endLine: integer("end_line").notNull(),
    startByte: integer("start_byte").notNull(),
    endByte: integer("end_byte").notNull(),
    content: text("content").notNull(),
    contentSha256: text("content_sha256").notNull(),
    tokenEstimate: integer("token_estimate").notNull(),
    searchVector: tsvector("search_vector"),
  },
  (table) => [
    index("code_chunks_snapshot_file_idx").on(table.snapshotId, table.filePath),
    index("code_chunks_sha_idx").on(table.contentSha256),
  ],
);

export const embeddingCache = pgTable(
  "embedding_cache",
  {
    contentSha256: text("content_sha256").notNull(),
    modelName: text("model_name").notNull(),
    dimensions: integer("dimensions").notNull(),
    embedding: pgVector("embedding").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [uniqueIndex("embedding_cache_pk_idx").on(table.contentSha256, table.modelName)],
);

export const chunkEmbeddings = pgTable(
  "chunk_embeddings",
  {
    chunkId: uuid("chunk_id")
      .primaryKey()
      .references(() => codeChunks.id, { onDelete: "cascade" }),
    snapshotId: uuid("snapshot_id")
      .notNull()
      .references(() => repositorySnapshots.id, { onDelete: "cascade" }),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    modelName: text("model_name").notNull(),
    dimensions: integer("dimensions").notNull(),
    embedding: pgVector("embedding").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("chunk_embeddings_snapshot_model_idx").on(table.snapshotId, table.modelName)],
);

export const conversations = pgTable(
  "conversations",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    snapshotId: uuid("snapshot_id").references(() => repositorySnapshots.id, {
      onDelete: "set null",
    }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("conversations_repo_user_idx").on(table.repositoryId, table.userId)],
);

export const messages = pgTable(
  "messages",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    conversationId: uuid("conversation_id")
      .notNull()
      .references(() => conversations.id, { onDelete: "cascade" }),
    role: text("role").notNull(),
    content: text("content").notNull(),
    citations: jsonb("citations").$type<unknown[]>().notNull().default([]),
    investigationSteps: jsonb("investigation_steps").$type<unknown[]>().notNull().default([]),
    graphNodeIds: jsonb("graph_node_ids").$type<string[]>().notNull().default([]),
    insufficientEvidence: boolean("insufficient_evidence").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("messages_conversation_idx").on(table.conversationId, table.createdAt)],
);

export const impactAnalyses = pgTable(
  "impact_analyses",
  {
    id: uuid("id").defaultRandom().primaryKey(),
    repositoryId: uuid("repository_id")
      .notNull()
      .references(() => repositories.id, { onDelete: "cascade" }),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    baseRef: text("base_ref").notNull(),
    headRef: text("head_ref").notNull(),
    baseCommitSha: text("base_commit_sha").notNull(),
    headCommitSha: text("head_commit_sha").notNull(),
    summary: jsonb("summary").$type<Record<string, unknown>>().notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  },
  (table) => [index("impact_analyses_repo_idx").on(table.repositoryId, table.createdAt)],
);
