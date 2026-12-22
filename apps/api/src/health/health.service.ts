import { Injectable } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import type { AppEnv } from "../config/env.validation";
import type { HealthResponseDto } from "./dto/health-response.dto";

@Injectable()
export class HealthService {
  constructor(private readonly configService: ConfigService<AppEnv, true>) {}

  getHealth(): HealthResponseDto {
    return {
      status: "ok",
      service: "reposneaker-api",
      version: "0.1.0",
      environment: this.configService.get("NODE_ENV", { infer: true }),
      timestamp: new Date().toISOString(),
      uptimeSeconds: Math.floor(process.uptime()),
    };
  }
}
