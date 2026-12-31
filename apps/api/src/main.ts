import { Logger, ValidationPipe } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { NestFactory } from "@nestjs/core";
import { DocumentBuilder, SwaggerModule } from "@nestjs/swagger";
import helmet from "helmet";
import { AppModule } from "./app.module";
import { HttpExceptionFilter } from "./common/filters/http-exception.filter";
import { LoggingInterceptor } from "./common/interceptors/logging.interceptor";
import { type AppEnv, parseCorsOrigins } from "./config/env.validation";

async function bootstrap(): Promise<void> {
  const logger = new Logger("Bootstrap");
  const app = await NestFactory.create(AppModule, {
    bufferLogs: true,
    rawBody: true,
  });

  const configService = app.get<ConfigService<AppEnv, true>>(ConfigService);
  const port = configService.get("API_PORT", { infer: true });
  const prefix = configService.get("API_PREFIX", { infer: true }).replace(/^\/+|\/+$/g, "");
  const corsOrigins = parseCorsOrigins(configService.get("CORS_ORIGIN", { infer: true }));

  app.use(helmet());
  app.setGlobalPrefix(prefix);
  app.enableShutdownHooks();

  app.enableCors({
    origin: corsOrigins,
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalInterceptors(new LoggingInterceptor());

  const swaggerConfig = new DocumentBuilder()
    .setTitle("RepoSneaker API")
    .setDescription("REST and SSE API for RepoSneaker codebase intelligence and change-impact analysis.")
    .setVersion("0.1.0")
    .addBearerAuth()
    .build();
  const document = SwaggerModule.createDocument(app, swaggerConfig);
  SwaggerModule.setup("api/docs", app, document);

  await app.listen(port);
  logger.log(
    JSON.stringify({
      event: "server_started",
      port,
      prefix: `/${prefix}`,
      swaggerPath: "/api/docs",
      corsOrigins,
    }),
  );
}

void bootstrap();
