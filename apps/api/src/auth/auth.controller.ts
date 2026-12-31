import { Body, Controller, Get, Post, UseGuards } from "@nestjs/common";
import { ApiBearerAuth, ApiOperation, ApiTags } from "@nestjs/swagger";
import { loginSchema, registerSchema } from "@reposneaker/contracts";
import { ZodValidationPipe } from "../common/pipes/zod-validation.pipe";
import { AuthService } from "./auth.service";
import { type AuthenticatedUser, CurrentUser, JwtAuthGuard } from "./jwt-auth.guard";

@ApiTags("auth")
@Controller("auth")
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post("register")
  @ApiOperation({ summary: "Register a new user account" })
  register(@Body(new ZodValidationPipe(registerSchema)) body: { email: string; name: string; password: string }) {
    return this.authService.register(body);
  }

  @Post("login")
  @ApiOperation({ summary: "Authenticate with email and password" })
  login(@Body(new ZodValidationPipe(loginSchema)) body: { email: string; password: string }) {
    return this.authService.login(body);
  }

  @Get("me")
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: "Get the authenticated user profile" })
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.authService.getProfile(user.id);
  }
}
