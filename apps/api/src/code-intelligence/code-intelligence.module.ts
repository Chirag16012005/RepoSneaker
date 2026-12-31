import { Module } from "@nestjs/common";
import { RepositoriesModule } from "../repositories/repositories.module";
import { SettingsModule } from "../settings/settings.module";
import { CodeIntelligenceController } from "./code-intelligence.controller";
import { CodeIntelligenceService } from "./code-intelligence.service";

@Module({
  imports: [RepositoriesModule, SettingsModule],
  controllers: [CodeIntelligenceController],
  providers: [CodeIntelligenceService],
  exports: [CodeIntelligenceService],
})
export class CodeIntelligenceModule {}
