import { Module } from "@nestjs/common";
import { RepositoriesModule } from "../repositories/repositories.module";
import { ImpactController } from "./impact.controller";
import { ImpactService } from "./impact.service";

@Module({
  imports: [RepositoriesModule],
  controllers: [ImpactController],
  providers: [ImpactService],
})
export class ImpactModule {}
