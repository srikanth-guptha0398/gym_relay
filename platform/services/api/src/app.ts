import { randomUUID } from "node:crypto";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import swagger from "@fastify/swagger";
import type { ErrorCode, ErrorEnvelope } from "@gymrelay/contracts";
import Fastify, { type FastifyError, type FastifyInstance } from "fastify";
import {
  hasZodFastifySchemaValidationErrors,
  jsonSchemaTransform,
  serializerCompiler,
  validatorCompiler,
  type ZodTypeProvider,
} from "fastify-type-provider-zod";
import { authPlugin } from "./auth/plugin.js";
import type { GoTrue } from "./auth/gotrue.js";
import type { TokenVerifier } from "./auth/tokens.js";
import type { Config } from "./config.js";
import type { Db } from "./db.js";
import { mapDbError } from "./dbErrors.js";
import { AppError, statusFor } from "./errors.js";
import { authRoutes } from "./routes/auth.js";
import { attendanceRoutes } from "./routes/attendance.js";
import { gymRoutes } from "./routes/gyms.js";
import { healthRoutes } from "./routes/health.js";
import { invitationRoutes } from "./routes/invitations.js";
import { meRoutes } from "./routes/me.js";
import { memberRoutes } from "./routes/members.js";
import { staffRoutes } from "./routes/staff.js";
import type { Mailer } from "./mail/mailer.js";

export interface AppDeps {
  config: Config;
  db: Db;
  gotrue: GoTrue;
  verifier: TokenVerifier;
  mailer: Mailer;
  /** The clock, in milliseconds. Replaced in tests to check the 30-second QR windows. */
  now?: () => number;
}

// A caller-supplied id is kept only if it is short and boring, so it can be logged and echoed without surprises.
const SAFE_REQUEST_ID = /^[A-Za-z0-9-]{8,64}$/;

function envelope(code: ErrorCode, message: string, requestId: string, details?: Record<string, unknown>): ErrorEnvelope {
  return { error: { code, message, requestId, ...(details ? { details } : {}) } };
}

export async function buildApp({ config, db, gotrue, verifier, mailer, now = Date.now }: AppDeps): Promise<FastifyInstance> {
  const app = Fastify({
    logger: {
      level: config.LOG_LEVEL,
      // Credentials and tokens must never reach the logs (docs/CLAUDE_TECHNICAL_HANDOFF.md section 9, P9).
      redact: ["req.headers.authorization", "req.headers.cookie", "res.headers['set-cookie']"],
    },
    genReqId: (request) => {
      const supplied = request.headers["x-request-id"];
      return typeof supplied === "string" && SAFE_REQUEST_ID.test(supplied) ? supplied : randomUUID();
    },
    // Reject absurd bodies early; business payloads in this API are small JSON documents.
    bodyLimit: 1_048_576,
  }).withTypeProvider<ZodTypeProvider>();

  app.setValidatorCompiler(validatorCompiler);
  app.setSerializerCompiler(serializerCompiler);

  app.addHook("onRequest", async (request, reply) => {
    reply.header("x-request-id", request.id);
  });

  await app.register(helmet);
  await app.register(cors, { origin: config.CORS_ORIGINS, credentials: true });
  // Coarse global ceiling. Authentication, invitation and export routes get their own, stricter limits when built.
  await app.register(rateLimit, { max: 300, timeWindow: "1 minute" });

  await app.register(swagger, {
    openapi: { info: { title: "GymRelay API", version: "0.1.0" }, servers: [{ url: "/" }] },
    transform: jsonSchemaTransform,
  });
  if (config.NODE_ENV !== "production") {
    app.get("/v1/openapi.json", { schema: { hide: true } }, async () => app.swagger());
  }

  app.setErrorHandler((error: FastifyError | AppError | Error, request, reply) => {
    const mapped = error instanceof AppError ? null : mapDbError(error);
    if (mapped) error = mapped;
    if (error instanceof AppError) {
      return reply.status(error.statusCode).send(envelope(error.code, error.message, request.id, error.details));
    }
    if (hasZodFastifySchemaValidationErrors(error)) {
      const fields = error.validation.map((issue) => ({ path: issue.instancePath || "/", problem: issue.message ?? "invalid" }));
      return reply.status(400).send(envelope("validation_failed", "The request was not valid.", request.id, { fields }));
    }
    const status = "statusCode" in error && typeof error.statusCode === "number" ? error.statusCode : 500;
    if (status === 429) {
      return reply.status(429).send(envelope("rate_limited", "Too many requests. Try again shortly.", request.id));
    }
    if (status >= 400 && status < 500) {
      return reply.status(status).send(envelope("validation_failed", "The request was not valid.", request.id));
    }
    // Unexpected failure: keep the detail in the logs, tell the caller only the request id.
    request.log.error({ err: error }, "unhandled error");
    return reply.status(statusFor("internal")).send(envelope("internal", "Something went wrong on our side.", request.id));
  });

  app.setNotFoundHandler((request, reply) =>
    reply.status(404).send(envelope("not_found", "That endpoint does not exist.", request.id)),
  );

  await app.register(authPlugin, { verifier });
  await app.register(healthRoutes, { prefix: "/v1", db });
  await app.register(authRoutes, { prefix: "/v1", gotrue, resetUrl: `${config.PUBLIC_APP_URL.replace(/\/+$/, "")}/reset-password` });
  await app.register(meRoutes, { prefix: "/v1", db });
  const publicAppUrl = config.PUBLIC_APP_URL;
  await app.register(gymRoutes, { prefix: "/v1", db });
  await app.register(staffRoutes, { prefix: "/v1", db, mailer, publicAppUrl });
  await app.register(memberRoutes, { prefix: "/v1", db, mailer, publicAppUrl });
  await app.register(invitationRoutes, { prefix: "/v1", db, gotrue, mailer, publicAppUrl });
  await app.register(attendanceRoutes, { prefix: "/v1", db, masterKey: Buffer.from(config.QR_MASTER_KEY, "base64"), now });

  return app;
}
