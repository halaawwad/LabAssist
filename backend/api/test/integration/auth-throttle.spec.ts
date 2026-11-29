import "reflect-metadata";
import request from "supertest";
import { Test } from "@nestjs/testing";
import { getOptionsToken } from "@nestjs/throttler";
import { AppModule } from "../../src/app.module";
import { configureApp } from "../../src/configure-app";
import { Mailer } from "../../src/mail/services/mailer.service";

describe("Sprint 1 request throttling", () => {
  it("rejects excess auth requests with 429 and Retry-After without leaking backend details", async () => {
    if (!process.env.DATABASE_URL?.includes("_test"))
      throw Error("Dedicated test database required");
    const module = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(getOptionsToken())
      .useValue([{ ttl: 60000, limit: 3 }])
      .overrideProvider(Mailer)
      .useValue({ send: async () => {} })
      .compile();
    const app = configureApp(module.createNestApplication(), { logRequest: () => {} });
    await app.init();
    try {
      for (let i = 0; i < 3; i++)
        expect(
          (
            await request(app.getHttpServer())
              .post("/v1/auth/login")
              .send({
                role: "STUDENT",
                identifier: "missing@stu.najah.edu",
                password: "WrongPassword123!",
              })
          ).status,
        ).toBe(401);
      const blocked = await request(app.getHttpServer())
        .post("/v1/auth/login")
        .send({
          role: "STUDENT",
          identifier: "missing@stu.najah.edu",
          password: "WrongPassword123!",
        });
      expect(blocked.status).toBe(429);
      expect(Number(blocked.headers["retry-after"])).toBeGreaterThan(0);
      expect(blocked.body.requestId).toMatch(/^[a-f\d-]{36}$/i);
      expect(JSON.stringify(blocked.body)).not.toContain("password_hash");
    } finally {
      await app.close();
    }
  });
});
