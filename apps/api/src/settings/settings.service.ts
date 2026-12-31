import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { UpdateProviderSettingsInput } from "@reposneaker/contracts";
import { decryptSecret, encryptSecret } from "../common/crypto.util";
import type { AppEnv } from "../config/env.validation";
import { DatabaseService } from "../database/database.service";

export interface DecryptedProviderConfig {
  llmConfig: {
    provider: string;
    model: string;
    base_url?: string;
    api_key?: string;
  };
  embeddingConfig: {
    provider: string;
    model: string;
    base_url?: string;
    api_key?: string;
  };
  githubToken?: string;
}

@Injectable()
export class SettingsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly configService: ConfigService<AppEnv, true>,
  ) {}

  private getMasterKey(): string {
    return this.configService.get("SETTINGS_ENCRYPTION_KEY", { infer: true });
  }

  async getPublicSettings(userId: string) {
    const pool = this.dbService.getPool();
    const res = await pool.query<{
      llm_provider: string;
      llm_model: string;
      llm_base_url: string;
      encrypted_llm_api_key: string | null;
      embedding_provider: string;
      embedding_model: string;
      embedding_base_url: string;
      encrypted_embedding_api_key: string | null;
      encrypted_github_token: string | null;
      updated_at: Date;
    }>(
      `
      SELECT llm_provider, llm_model, llm_base_url, encrypted_llm_api_key,
             embedding_provider, embedding_model, embedding_base_url,
             encrypted_embedding_api_key, encrypted_github_token, updated_at
      FROM user_provider_settings
      WHERE user_id = $1::uuid
      LIMIT 1
      `,
      [userId],
    );
    const row = res.rows[0];
    return {
      llmProvider: row?.llm_provider ?? "none",
      llmModel: row?.llm_model ?? "",
      llmBaseUrl: row?.llm_base_url ?? "",
      hasLlmApiKey: Boolean(row?.encrypted_llm_api_key),
      embeddingProvider: row?.embedding_provider ?? "none",
      embeddingModel: row?.embedding_model ?? "",
      embeddingBaseUrl: row?.embedding_base_url ?? "",
      hasEmbeddingApiKey: Boolean(row?.encrypted_embedding_api_key),
      hasGithubToken: Boolean(row?.encrypted_github_token),
      updatedAt: row?.updated_at?.toISOString() ?? null,
    };
  }

  async updateSettings(userId: string, input: UpdateProviderSettingsInput) {
    const pool = this.dbService.getPool();
    const masterKey = this.getMasterKey();

    const existing = await pool.query<{
      llm_provider: string;
      llm_model: string;
      llm_base_url: string;
      encrypted_llm_api_key: string | null;
      embedding_provider: string;
      embedding_model: string;
      embedding_base_url: string;
      encrypted_embedding_api_key: string | null;
      encrypted_github_token: string | null;
    }>(
      `SELECT * FROM user_provider_settings WHERE user_id = $1::uuid LIMIT 1`,
      [userId],
    );
    const cur = existing.rows[0];

    const encLlmKey =
      input.llmApiKey !== undefined
        ? input.llmApiKey
          ? encryptSecret(input.llmApiKey, masterKey)
          : null
        : (cur?.encrypted_llm_api_key ?? null);

    const encEmbKey =
      input.embeddingApiKey !== undefined
        ? input.embeddingApiKey
          ? encryptSecret(input.embeddingApiKey, masterKey)
          : null
        : (cur?.encrypted_embedding_api_key ?? null);

    const encGhToken =
      input.githubToken !== undefined
        ? input.githubToken
          ? encryptSecret(input.githubToken, masterKey)
          : null
        : (cur?.encrypted_github_token ?? null);

    await pool.query(
      `
      INSERT INTO user_provider_settings
        (user_id, llm_provider, llm_model, llm_base_url, encrypted_llm_api_key,
         embedding_provider, embedding_model, embedding_base_url, encrypted_embedding_api_key,
         encrypted_github_token, updated_at)
      VALUES ($1::uuid, $2, $3, $4, $5, $6, $7, $8, $9, $10, NOW())
      ON CONFLICT (user_id) DO UPDATE SET
        llm_provider = EXCLUDED.llm_provider,
        llm_model = EXCLUDED.llm_model,
        llm_base_url = EXCLUDED.llm_base_url,
        encrypted_llm_api_key = EXCLUDED.encrypted_llm_api_key,
        embedding_provider = EXCLUDED.embedding_provider,
        embedding_model = EXCLUDED.embedding_model,
        embedding_base_url = EXCLUDED.embedding_base_url,
        encrypted_embedding_api_key = EXCLUDED.encrypted_embedding_api_key,
        encrypted_github_token = EXCLUDED.encrypted_github_token,
        updated_at = NOW()
      `,
      [
        userId,
        input.llmProvider ?? cur?.llm_provider ?? "none",
        input.llmModel ?? cur?.llm_model ?? "",
        input.llmBaseUrl ?? cur?.llm_base_url ?? "",
        encLlmKey,
        input.embeddingProvider ?? cur?.embedding_provider ?? "none",
        input.embeddingModel ?? cur?.embedding_model ?? "",
        input.embeddingBaseUrl ?? cur?.embedding_base_url ?? "",
        encEmbKey,
        encGhToken,
      ],
    );

    return this.getPublicSettings(userId);
  }

  async resolveDecryptedForUser(userId: string): Promise<DecryptedProviderConfig> {
    const pool = this.dbService.getPool();
    const masterKey = this.getMasterKey();
    const res = await pool.query<{
      llm_provider: string;
      llm_model: string;
      llm_base_url: string;
      encrypted_llm_api_key: string | null;
      embedding_provider: string;
      embedding_model: string;
      embedding_base_url: string;
      encrypted_embedding_api_key: string | null;
      encrypted_github_token: string | null;
    }>(`SELECT * FROM user_provider_settings WHERE user_id = $1::uuid LIMIT 1`, [userId]);

    const row = res.rows[0];
    const defaultGh = this.configService.get("GITHUB_DEFAULT_TOKEN", { infer: true });

    return {
      llmConfig: {
        provider: row && row.llm_provider !== "none" ? row.llm_provider : "none",
        model: row?.llm_model || "",
        base_url: row?.llm_base_url || undefined,
        api_key: decryptSecret(row?.encrypted_llm_api_key, masterKey) ?? undefined,
      },
      embeddingConfig: {
        provider: row && row.embedding_provider !== "none" ? row.embedding_provider : "none",
        model: row?.embedding_model || "",
        base_url: row?.embedding_base_url || undefined,
        api_key: decryptSecret(row?.encrypted_embedding_api_key, masterKey) ?? undefined,
      },
      githubToken: decryptSecret(row?.encrypted_github_token, masterKey) ?? (defaultGh || undefined),
    };
  }
}
