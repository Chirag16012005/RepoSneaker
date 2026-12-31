import { Injectable, NotFoundException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { ChatMessageInput } from "@reposneaker/contracts";
import { CodeIntelligenceService } from "../code-intelligence/code-intelligence.service";
import type { AppEnv } from "../config/env.validation";
import { DatabaseService } from "../database/database.service";
import { RepositoriesService } from "../repositories/repositories.service";
import { SettingsService } from "../settings/settings.service";

@Injectable()
export class ConversationsService {
  constructor(
    private readonly dbService: DatabaseService,
    private readonly repositoriesService: RepositoriesService,
    private readonly codeIntelService: CodeIntelligenceService,
    private readonly settingsService: SettingsService,
    private readonly configService: ConfigService<AppEnv, true>,
  ) {}

  async listConversations(userId: string, repositoryId: string) {
    await this.repositoriesService.assertOwnedRepository(userId, repositoryId);
    const pool = this.dbService.getPool();
    const res = await pool.query(
      `
      SELECT id::text, repository_id::text AS "repositoryId", snapshot_id::text AS "snapshotId",
             title, created_at AS "createdAt", updated_at AS "updatedAt"
      FROM conversations
      WHERE repository_id = $1::uuid AND user_id = $2::uuid
      ORDER BY updated_at DESC
      LIMIT 40
      `,
      [repositoryId, userId],
    );
    return res.rows;
  }

  async getConversationMessages(userId: string, repositoryId: string, conversationId: string) {
    await this.repositoriesService.assertOwnedRepository(userId, repositoryId);
    const pool = this.dbService.getPool();
    const conv = await pool.query<{ id: string; title: string; snapshot_id: string | null }>(
      `
      SELECT id::text, title, snapshot_id::text
      FROM conversations
      WHERE id = $1::uuid AND repository_id = $2::uuid AND user_id = $3::uuid
      LIMIT 1
      `,
      [conversationId, repositoryId, userId],
    );
    if (!conv.rows[0]) {
      throw new NotFoundException("Conversation not found");
    }

    const msgs = await pool.query(
      `
      SELECT id::text, conversation_id::text AS "conversationId", role, content,
             citations, investigation_steps AS "investigationSteps",
             graph_node_ids AS "graphNodeIds", insufficient_evidence AS "insufficientEvidence",
             created_at AS "createdAt"
      FROM messages
      WHERE conversation_id = $1::uuid
      ORDER BY created_at ASC
      `,
      [conversationId],
    );
    return {
      conversation: {
        id: conv.rows[0].id,
        title: conv.rows[0].title,
        snapshotId: conv.rows[0].snapshot_id,
      },
      messages: msgs.rows,
    };
  }

  async streamInvestigation(
    userId: string,
    repositoryId: string,
    input: ChatMessageInput,
    onEvent: (event: string, data: unknown) => void,
  ): Promise<void> {
    const snap = await this.codeIntelService.resolveSnapshotId(userId, repositoryId, input.snapshotId);
    const pool = this.dbService.getPool();

    let conversationId = input.conversationId;
    if (conversationId) {
      const check = await pool.query(
        `SELECT id::text FROM conversations WHERE id = $1::uuid AND repository_id = $2::uuid AND user_id = $3::uuid LIMIT 1`,
        [conversationId, repositoryId, userId],
      );
      if (!check.rows[0]) {
        throw new NotFoundException("Conversation not found");
      }
    } else {
      const title = input.question.slice(0, 72);
      const created = await pool.query<{ id: string }>(
        `
        INSERT INTO conversations (repository_id, snapshot_id, user_id, title)
        VALUES ($1::uuid, $2::uuid, $3::uuid, $4)
        RETURNING id::text
        `,
        [repositoryId, snap.snapshotId, userId, title],
      );
      conversationId = created.rows[0]!.id;
    }

    onEvent("meta", { conversationId, snapshotId: snap.snapshotId, commitSha: snap.commitSha });

    // Load prior messages for context before inserting current user prompt
    const historyRes = await pool.query<{ role: string; content: string }>(
      `SELECT role, content FROM messages WHERE conversation_id = $1::uuid ORDER BY created_at ASC LIMIT 8`,
      [conversationId],
    );

    await pool.query(
      `INSERT INTO messages (conversation_id, role, content) VALUES ($1::uuid, 'user', $2)`,
      [conversationId, input.question],
    );
    await pool.query(`UPDATE conversations SET updated_at = NOW() WHERE id = $1::uuid`, [
      conversationId,
    ]);

    const aiUrl = this.configService.get("AI_SERVICE_URL", { infer: true }).replace(/\/+$/, "");
    const aiToken = this.configService.get("AI_INTERNAL_TOKEN", { infer: true });

    const headers: Record<string, string> = { "Content-Type": "application/json" };
    if (aiToken) headers["x-internal-token"] = aiToken;

    interface FinalInvestigationPayload {
      answer: string;
      citations: unknown[];
      investigationSteps: unknown[];
      graphNodeIds: string[];
      insufficientEvidence: boolean;
    }
    let finalPayload: FinalInvestigationPayload | null = null;

    const response = await fetch(`${aiUrl}/investigate/stream`, {
      method: "POST",
      headers,
      body: JSON.stringify({
        repository_id: repositoryId,
        snapshot_id: snap.snapshotId,
        commit_sha: snap.commitSha,
        question: input.question,
        history: historyRes.rows,
      }),
    });

    if (!response.ok || !response.body) {
      throw new Error(`AI service returned HTTP ${response.status}`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";

    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });

      let sepIdx = buffer.indexOf("\n\n");
      while (sepIdx !== -1) {
        const block = buffer.slice(0, sepIdx);
        buffer = buffer.slice(sepIdx + 2);
        sepIdx = buffer.indexOf("\n\n");

        let evtName = "message";
        const dataLines: string[] = [];
        for (const line of block.split(/\r?\n/)) {
          if (line.startsWith("event:")) {
            evtName = line.slice(6).trim();
          } else if (line.startsWith("data:")) {
            dataLines.push(line.slice(5).trim());
          }
        }
        if (dataLines.length === 0) continue;
        const rawData = dataLines.join("\n");
        try {
          const parsed = JSON.parse(rawData) as Record<string, unknown>;
          if (evtName === "done") {
            finalPayload = parsed as unknown as FinalInvestigationPayload;
          } else {
            onEvent(evtName, parsed);
          }
        } catch {
          onEvent(evtName, { raw: rawData });
        }
      }
    }

    if (finalPayload) {
      const saved = await pool.query<{ id: string; created_at: Date }>(
        `
        INSERT INTO messages
          (conversation_id, role, content, citations, investigation_steps, graph_node_ids, insufficient_evidence)
        VALUES ($1::uuid, 'assistant', $2, $3::jsonb, $4::jsonb, $5::jsonb, $6)
        RETURNING id::text, created_at
        `,
        [
          conversationId,
          finalPayload.answer,
          JSON.stringify(finalPayload.citations ?? []),
          JSON.stringify(finalPayload.investigationSteps ?? []),
          JSON.stringify(finalPayload.graphNodeIds ?? []),
          Boolean(finalPayload.insufficientEvidence),
        ],
      );
      onEvent("done", {
        ...finalPayload,
        conversationId,
        messageId: saved.rows[0]!.id,
        createdAt: saved.rows[0]!.created_at.toISOString(),
      });
    }
  }
}
