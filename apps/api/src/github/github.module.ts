import { Module } from "@nestjs/common";
import { RepositoriesModule } from "../repositories/repositories.module";
import { GithubWebhookController } from "./github-webhook.controller";

@Module({
  imports: [RepositoriesModule],
  controllers: [GithubWebhookController],
})
export class GithubModule {}
