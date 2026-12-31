import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { type ChatMessageInput, chatMessageSchema } from "@reposneaker/contracts";
import type { Response } from "express";
import { type AuthenticatedUser, CurrentUser, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import { ConversationsService } from "./conversations.service";

@ApiTags("conversations")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("repositories/:id")
export class ConversationsController {
  constructor(private readonly conversationsService: ConversationsService) {}

  @Get("conversations")
  @ApiOperation({ summary: "List conversations for a repository" })
  list(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.conversationsService.listConversations(user.id, id);
  }

  @Get("conversations/:convId")
  @ApiOperation({ summary: "Fetch messages, citations, and investigation steps for a conversation" })
  getMessages(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("convId", ParseUUIDPipe) convId: string,
  ) {
    return this.conversationsService.getConversationMessages(user.id, id, convId);
  }

  @Post("chat/stream")
  @ApiOperation({ summary: "Stream a multi-step LangGraph repository investigation via SSE" })
  async streamChat(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(chatMessageSchema)) body: ChatMessageInput,
    @Res() res: Response,
  ): Promise<void> {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    const writeEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    try {
      await this.conversationsService.streamInvestigation(user.id, id, body, writeEvent);
    } catch (err) {
      writeEvent("error", {
        message: err instanceof Error ? err.message : "Investigation streaming failed",
      });
    } finally {
      res.end();
    }
  }
}
