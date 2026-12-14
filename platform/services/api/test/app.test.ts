import { ErrorEnvelope, ReadyResponse } from "@gymrelay/contracts";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../src/app.js";
import { AppError } from "../src/errors.js";
import { fakeDb, fakeGoTrue, fakeVerifier, recordingMailer, testConfig } from "./helpers.js";

type App = Awaited<ReturnType<typeof buildApp>>;
let app: App | undefined;
afterEach(async () => {
  await app?.close();
  app = undefined;
});

async function start(options: { ping?: boolean; production?: boolean } = {}): Promise<App> {
  app = await buildApp({
    config: testConfig({ NODE_ENV: options.production ? "production" : "test" }),
    db: fakeDb(options.ping ?? true),
    gotrue: fakeGoTrue(),
    verifier: fakeVerifier,
    mailer: recordingMailer().mailer,
  });
  return app;
}

describe("health", () => {
  it("live answers ok", async () => {
    const response = await (await start()).inject({ method: "GET", url: "/v1/health/live" });
    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
  });

  it("ready is 200 and matches the contract when the database is up", async () => {
    const response = await (await start()).inject({ method: "GET", url: "/v1/health/ready" });
    expect(response.statusCode).toBe(200);
    expect(ReadyResponse.parse(response.json())).toEqual({ status: "ready", checks: { database: "up" } });
  });

  it("ready is 503 and says degraded when the database is down", async () => {
    const response = await (await start({ ping: false })).inject({ method: "GET", url: "/v1/health/ready" });
    expect(response.statusCode).toBe(503);
    expect(ReadyResponse.parse(response.json())).toEqual({ status: "degraded", checks: { database: "down" } });
  });
});

describe("request ids", () => {
  it("generates one and returns it in the header", async () => {
    const response = await (await start()).inject({ method: "GET", url: "/v1/health/live" });
    expect(response.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("keeps a sensible caller-supplied id", async () => {
    const response = await (await start()).inject({ method: "GET", url: "/v1/health/live", headers: { "x-request-id": "client-req-1234" } });
    expect(response.headers["x-request-id"]).toBe("client-req-1234");
  });

  it("replaces an id that could be used to smuggle content into logs", async () => {
    const response = await (await start()).inject({
      method: "GET",
      url: "/v1/health/live",
      headers: { "x-request-id": "<script>alert(1)</script>" },
    });
    expect(response.headers["x-request-id"]).toMatch(/^[0-9a-f-]{36}$/);
  });
});

describe("error envelope", () => {
  it("answers an unknown route with a not_found envelope carrying the request id", async () => {
    const response = await (await start()).inject({ method: "GET", url: "/v1/nope" });
    expect(response.statusCode).toBe(404);
    const body = ErrorEnvelope.parse(response.json());
    expect(body.error.code).toBe("not_found");
    expect(body.error.requestId).toBe(response.headers["x-request-id"]);
  });

  it("turns schema failures into validation_failed with field problems", async () => {
    const instance = await start();
    instance.withTypeProvider<import("fastify-type-provider-zod").ZodTypeProvider>().post(
      "/v1/_test/echo",
      { schema: { body: z.object({ email: z.email() }) } },
      async (request) => request.body,
    );
    const response = await instance.inject({ method: "POST", url: "/v1/_test/echo", payload: { email: "nope" } });
    expect(response.statusCode).toBe(400);
    const body = ErrorEnvelope.parse(response.json());
    expect(body.error.code).toBe("validation_failed");
    expect(body.error.details).toHaveProperty("fields");
  });

  it("returns an AppError's code, status and safe message", async () => {
    const instance = await start();
    instance.get("/v1/_test/forbidden", async () => {
      throw new AppError("forbidden", "You cannot do that.");
    });
    const response = await instance.inject({ method: "GET", url: "/v1/_test/forbidden" });
    expect(response.statusCode).toBe(403);
    expect(ErrorEnvelope.parse(response.json()).error).toMatchObject({ code: "forbidden", message: "You cannot do that." });
  });

  it("hides the detail of an unexpected failure", async () => {
    const instance = await start();
    instance.get("/v1/_test/boom", async () => {
      throw new Error("connect failed for postgres://gymrelay_api:hunter2@db/prod");
    });
    const response = await instance.inject({ method: "GET", url: "/v1/_test/boom" });
    expect(response.statusCode).toBe(500);
    expect(response.body).not.toContain("hunter2");
    expect(response.body).not.toContain("postgres://");
    expect(ErrorEnvelope.parse(response.json()).error.code).toBe("internal");
  });

  it("rejects malformed JSON as a client error, not a server error", async () => {
    const instance = await start();
    instance.post("/v1/_test/json", async (request) => request.body);
    const response = await instance.inject({ method: "POST", url: "/v1/_test/json", headers: { "content-type": "application/json" }, payload: "{bad" });
    expect(response.statusCode).toBe(400);
    expect(ErrorEnvelope.parse(response.json()).error.code).toBe("validation_failed");
  });
});

describe("hardening", () => {
  it("sends security headers and does not announce the framework", async () => {
    const response = await (await start()).inject({ method: "GET", url: "/v1/health/live" });
    expect(response.headers["x-content-type-options"]).toBe("nosniff");
    expect(response.headers["x-powered-by"]).toBeUndefined();
  });

  it("allows the configured browser origin and no other", async () => {
    const instance = await start();
    const allowed = await instance.inject({ method: "GET", url: "/v1/health/live", headers: { origin: "http://localhost:3000" } });
    const other = await instance.inject({ method: "GET", url: "/v1/health/live", headers: { origin: "https://evil.example" } });
    expect(allowed.headers["access-control-allow-origin"]).toBe("http://localhost:3000");
    expect(other.headers["access-control-allow-origin"]).toBeUndefined();
  });

  it("serves the OpenAPI document outside production only", async () => {
    const dev = await (await start()).inject({ method: "GET", url: "/v1/openapi.json" });
    expect(dev.statusCode).toBe(200);
    expect(Object.keys(dev.json().paths)).toContain("/v1/health/live");
    await app?.close();
    const prod = await (await start({ production: true })).inject({ method: "GET", url: "/v1/openapi.json" });
    expect(prod.statusCode).toBe(404);
  });
});
