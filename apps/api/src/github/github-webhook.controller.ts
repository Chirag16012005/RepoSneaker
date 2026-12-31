import {
  BadRequestException,
  Controller,
  Headers,
  HttpCode,
  Post,
  type RawBodyRequest,
  Req,
  UnauthorizedException,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { ApiOperation, ApiTags } from "@nestjs/swagger";
import type { Request } from "express";
import { verifyGithubWebhookSignature } from "../common/crypto.util";
import type { AppEnv } from "../config/env.validation";
import { RepositoriesService } from "../repositories/repositories.service";

@ApiTags("webhooks")
@Controller("webhooks/github")
export class GithubWebhookController {
  constructor(
    private readonly configService: ConfigService<AppEnv, true>,
    private readonly repositoriesService: RepositoriesService,
  ) {}

  @Post()
  @HttpCode(200)
  @ApiOperation({ summary: "Receive signed GitHub push webhooks to trigger incremental indexing" })
  async handleWebhook(
    @Req() req: RawBodyRequest<Request>,
    @Headers("x-hub-signature-256") signature?: string,
    @Headers("x-github-event") event?: string,
  ) {
    const secret = this.configService.get("GITHUB_WEBHOOK_SECRET", { infer: true });
    if (!secret) {
      throw new UnauthorizedException("GITHUB_WEBHOOK_SECRET is not configured");
    }
    const rawBody = req.rawBody ?? Buffer.from(JSON.stringify(req.body ?? {}));
    if (!verifyGithubWebhookSignature(rawBody, signature, secret)) {
      throw new UnauthorizedException("Invalid GitHub webhook signature");
    }

    if (event === "ping") {
      return { ok: true, event: "ping" };
    }
    if (event !== "push") {
      return { ok: true, ignored: true, event };
    }

    const payload = req.body as {
      ref?: string;
      after?: string;
      repository?: { full_name?: string };
    };
    const fullName = payload.repository?.full_name;
    const commitSha = payload.after;
    const branch = payload.ref?.replace(/^refs\/heads\//, "") ?? "main";
    if (!fullName || !commitSha || /^0+$/.test(commitSha)) {
      throw new BadRequestException("Missing repository or commit SHA in push payload");
    }

    const jobs = await this.repositoriesService.triggerWebhookReindex(fullName, branch, commitSha);
    return { ok: true, triggeredJobs: jobs };
  }
}
