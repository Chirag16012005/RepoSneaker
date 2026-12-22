import { INestApplication, ValidationPipe } from "@nestjs/common";
import { Test, TestingModule } from "@nestjs/testing";
import * as request from "supertest";
import { AppModule } from "../src/app.module";
import { HttpExceptionFilter } from "../src/common/filters/http-exception.filter";

describe("Health endpoint (e2e)", () => {
  let app: INestApplication;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    app.setGlobalPrefix("api/v1");
    app.useGlobalPipes(
      new ValidationPipe({
        whitelist: true,
        forbidNonWhitelisted: true,
        transform: true,
      }),
    );
    app.useGlobalFilters(new HttpExceptionFilter());
    await app.init();
  });

  afterAll(async () => {
    await app.close();
  });

  it("GET /api/v1/health returns 200 with service metadata", async () => {
    const response = await request(app.getHttpServer()).get("/api/v1/health").expect(200);
    expect(response.body.status).toBe("ok");
    expect(response.body.service).toBe("reposneaker-api");
    expect(response.body.version).toBe("0.1.0");
    expect(typeof response.body.uptimeSeconds).toBe("number");
  });

  it("GET /api/v1/nonexistent returns consistent error envelope", async () => {
    const response = await request(app.getHttpServer()).get("/api/v1/nonexistent").expect(404);
    expect(response.body.statusCode).toBe(404);
    expect(response.body.path).toBe("/api/v1/nonexistent");
    expect(typeof response.body.timestamp).toBe("string");
  });
});
