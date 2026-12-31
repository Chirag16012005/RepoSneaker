import { Body, Controller, Get, Param, ParseUUIDPipe, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { type ImpactRequestInput, impactRequestSchema } from "@reposneaker/contracts";
import { type AuthenticatedUser, CurrentUser, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import { ImpactService } from "./impact.service";

@ApiTags("impact")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("repositories/:id/impact")
export class ImpactController {
  constructor(private readonly impactService: ImpactService) {}

  @Get()
  @ApiOperation({ summary: "List recent change-impact analyses for a repository" })
  list(@CurrentUser() user: AuthenticatedUser, @Param("id", ParseUUIDPipe) id: string) {
    return this.impactService.listAnalyses(user.id, id);
  }

  @Post()
  @ApiOperation({ summary: "Analyze Git diff and traverse confirmed vs potential dependency impacts" })
  analyze(
    @CurrentUser() user: AuthenticatedUser,
    @Param("id", ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(impactRequestSchema)) body: ImpactRequestInput,
  ) {
    return this.impactService.analyzeImpact(user.id, id, body);
  }
}
