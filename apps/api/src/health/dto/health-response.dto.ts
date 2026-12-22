import { ApiProperty } from "@nestjs/swagger";

export class HealthResponseDto {
  @ApiProperty({ enum: ["ok", "degraded", "error"], example: "ok" })
  status!: "ok" | "degraded" | "error";

  @ApiProperty({ example: "reposneaker-api" })
  service!: string;

  @ApiProperty({ example: "0.1.0" })
  version!: string;

  @ApiProperty({ example: "development" })
  environment!: string;

  @ApiProperty({ example: "2026-12-22T04:00:00.000Z" })
  timestamp!: string;

  @ApiProperty({ example: 12 })
  uptimeSeconds!: number;
}
