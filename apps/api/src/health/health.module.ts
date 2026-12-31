import { Module } from "@nestjs/common";
import { RepositoriesModule } from "../repositories/repositories.module";
import { HealthController } from "./health.controller";
import { HealthService } from "./health.service";

@Module({
  imports: [RepositoriesModule],
  controllers: [HealthController],
  providers: [HealthService],
})
export class HealthModule {}
