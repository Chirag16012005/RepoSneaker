import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Res,
  UseGuards,
} from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import {
  type ImportRepositoryInput,
  importRepositorySchema,
  type ReindexRepositoryInput,
  reindexRepositorySchema,
} from "@reposneaker/contracts";
import type { Response } from "express";
import { type AuthenticatedUser, CurrentUser, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import { RepositoriesService } from "./repositories.service";

@ApiTags("repositories")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("repositories")
export class RepositoriesController {
  constructor(private readonly repositoriesService: RepositoriesService) {}

  @Get()
  @ApiOperation({ summary: "List repositories owned by the authenticated user" })
  list(@CurrentUser() user: AuthenticatedUser) {
    return this.repositoriesService.listForUser(user.id);
  }

  @Post()
  @ApiOperation({ summary: "Submit a GitHub repository URL and queue indexing" })
  importRepository(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(importRepositorySchema)) body: ImportRepositoryInput,
  ) {
    return this.repositoriesService.importRepository(user.id, body);
  }

  @Get(":id")
  @ApiOperation({ summary: "Get repository overview, snapshots, and indexing job history" })
  getDetails(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.repositoriesService.getDetails(user.id, id);
  }

  @Post(":id/reindex")
  @ApiOperation({ summary: "Trigger incremental or commit-specific re-indexing" })
  reindex(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(reindexRepositorySchema)) body: ReindexRepositoryInput,
  ) {
    return this.repositoriesService.reindexRepository(user.id, id, body);
  }

  @Delete(":id")
  @ApiOperation({ summary: "Delete a repository and its indexed snapshots" })
  remove(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
  ) {
    return this.repositoriesService.deleteRepository(user.id, id);
  }

  @Get(":id/jobs/:jobId")
  @ApiOperation({ summary: "Get indexing job progress" })
  getJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("jobId", ParseUUIDPipe) jobId: string,
  ) {
    return this.repositoriesService.getJob(user.id, id, jobId);
  }

  @Get(":id/jobs/:jobId/stream")
  @ApiOperation({ summary: "Stream live indexing progress via Server-Sent Events" })
  async streamJob(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Param("jobId", ParseUUIDPipe) jobId: string,
    @Res() res: Response,
  ): Promise<void> {
    const initial = await this.repositoriesService.getJob(user.id, id, jobId);

    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.flushHeaders();

    const writeEvent = (event: string, data: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
    };

    writeEvent("progress", initial);
    if (initial.stage === "completed" || initial.stage === "failed") {
      res.end();
      return;
    }

    let closed = false;
    const unsubscribe = this.repositoriesService.subscribeJobEvents(jobId, (update) => {
      if (!closed) {
        writeEvent("progress", update);
      }
    });

    const poller = setInterval(() => {
      void this.repositoriesService
        .getJob(user.id, id, jobId)
        .then((job) => {
          if (closed) return;
          writeEvent("progress", job);
          if (job.stage === "completed" || job.stage === "failed") {
            cleanup();
            res.end();
          }
        })
        .catch(() => {
          cleanup();
          res.end();
        });
    }, 1500);

    const cleanup = () => {
      if (closed) return;
      closed = true;
      clearInterval(poller);
      unsubscribe();
    };

    res.on("close", cleanup);
  }
}
