import { Body, Controller, Get, Put, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { type UpdateProviderSettingsInput, updateProviderSettingsSchema } from "@reposneaker/contracts";
import { type AuthenticatedUser, CurrentUser, JwtAuthGuard } from "../auth/jwt-auth.guard";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import { SettingsService } from "./settings.service";

@ApiTags("settings")
@ApiBearerAuth()
@UseGuards(JwtAuthGuard)
@Controller("settings/providers")
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get()
  @ApiOperation({ summary: "Get masked AI/embedding/GitHub provider configuration" })
  getSettings(@CurrentUser() user: AuthenticatedUser) {
    return this.settingsService.getPublicSettings(user.id);
  }

  @Put()
  @ApiOperation({ summary: "Update and encrypt AI/embedding/GitHub provider credentials" })
  updateSettings(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(updateProviderSettingsSchema)) body: UpdateProviderSettingsInput,
  ) {
    return this.settingsService.updateSettings(user.id, body);
  }
}
