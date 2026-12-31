import { Module } from "@nestjs/common";
import { CodeIntelligenceModule } from "../code-intelligence/code-intelligence.module";
import { RepositoriesModule } from "../repositories/repositories.module";
import { SettingsModule } from "../settings/settings.module";
import { ConversationsController } from "./conversations.controller";
import { ConversationsService } from "./conversations.service";

@Module({
  imports: [RepositoriesModule, CodeIntelligenceModule, SettingsModule],
  controllers: [ConversationsController],
  providers: [ConversationsService],
})
export class ConversationsModule {}
