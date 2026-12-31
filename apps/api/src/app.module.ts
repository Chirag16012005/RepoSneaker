import { Module } from "@nestjs/common";
import { ConfigModule, ConfigService } from "@nestjs/config";
import { APP_GUARD } from "@nestjs/core";
import { ThrottlerGuard, ThrottlerModule } from "@nestjs/throttler";
import { AuthModule } from "./auth/auth.module";
import { CodeIntelligenceModule } from "./code-intelligence/code-intelligence.module";
import { type AppEnv, validateEnv } from "./config/env.validation";
import { ConversationsModule } from "./conversations/conversations.module";
import { DatabaseModule } from "./database/database.module";
import { GithubModule } from "./github/github.module";
import { HealthModule } from "./health/health.module";
import { ImpactModule } from "./impact/impact.module";
import { RepositoriesModule } from "./repositories/repositories.module";
import { SettingsModule } from "./settings/settings.module";

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      validate: validateEnv,
      envFilePath: [".env.local", ".env", "../../.env"],
    }),
    ThrottlerModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService<AppEnv, true>) => [
        {
          ttl: config.get("RATE_LIMIT_TTL_SECONDS", { infer: true }) * 1000,
          limit: config.get("RATE_LIMIT_MAX_REQUESTS", { infer: true }),
        },
      ],
    }),
    DatabaseModule,
    AuthModule,
    SettingsModule,
    RepositoriesModule,
    CodeIntelligenceModule,
    ConversationsModule,
    ImpactModule,
    GithubModule,
    HealthModule,
  ],
  providers: [
    {
      provide: APP_GUARD,
      useClass: ThrottlerGuard,
    },
  ],
})
export class AppModule {}
