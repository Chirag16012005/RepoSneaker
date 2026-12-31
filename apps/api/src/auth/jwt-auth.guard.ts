import {
  CanActivate,
  ExecutionContext,
  Injectable,
  UnauthorizedException,
  createParamDecorator,
} from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import * as jwt from "jsonwebtoken";
import type { Request } from "express";
import type { AppEnv } from "../config/env.validation";

export interface AuthenticatedUser {
  id: string;
  email: string;
  name: string;
}

export type AuthenticatedRequest = Request & { user: AuthenticatedUser };

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(private readonly configService: ConfigService<AppEnv, true>) {}

  canActivate(context: ExecutionContext): boolean {
    const request = context.switchToHttp().getRequest<Request>();
    let token: string | undefined;

    const authHeader = request.headers.authorization;
    if (authHeader && authHeader.startsWith("Bearer ")) {
      token = authHeader.slice(7).trim();
    } else if (typeof request.query.token === "string" && request.query.token.trim()) {
      token = request.query.token.trim();
    }

    if (!token) {
      throw new UnauthorizedException("Authentication token is required");
    }

    const secret = this.configService.get("JWT_SECRET", { infer: true });
    try {
      const payload = jwt.verify(token, secret) as jwt.JwtPayload & {
        sub?: string;
        email?: string;
        name?: string;
      };
      if (!payload.sub || !payload.email) {
        throw new UnauthorizedException("Invalid token payload");
      }
      (request as AuthenticatedRequest).user = {
        id: payload.sub,
        email: payload.email,
        name: payload.name ?? payload.email,
      };
      return true;
    } catch {
      throw new UnauthorizedException("Invalid or expired authentication token");
    }
  }
}

export const CurrentUser = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): AuthenticatedUser => {
    const req = ctx.switchToHttp().getRequest<AuthenticatedRequest>();
    return req.user;
  },
);
