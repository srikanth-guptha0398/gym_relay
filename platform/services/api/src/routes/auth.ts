import { LoginRequest, RecoverRequest, RefreshRequest, ResetPasswordRequest, Session } from "@gymrelay/contracts";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import { z } from "zod";
import type { GoTrue, GoTrueSession } from "../auth/gotrue.js";
import { AppError } from "../errors.js";

const toSession = (s: GoTrueSession): Session => ({
  accessToken: s.accessToken,
  refreshToken: s.refreshToken,
  expiresIn: s.expiresIn,
  expiresAt: s.expiresAt,
});

// Deliberately one message for "no such account" and "wrong password" so the response cannot be used to find accounts.
const BAD_LOGIN = "The email or password is not right.";

export interface AuthRouteDeps {
  gotrue: GoTrue;
  /** Where the password-reset link in the email should land. */
  resetUrl: string;
}

/**
 * Sign-in for the dashboard and the apps. The API sits in front of the sign-in service so clients need one address and
 * no provider keys, and so limits and messages are ours. Strict per-address and per-IP limits apply to every route here.
 */
export const authRoutes: FastifyPluginAsync<AuthRouteDeps> = async (app, { gotrue, resetUrl }) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();
  const limit = (max: number, key: (body: unknown) => string) => ({
    rateLimit: {
      max,
      timeWindow: "1 minute",
      hook: "preHandler" as const,
      keyGenerator: (request: { ip: string; body?: unknown }) => `${request.ip}|${key(request.body)}`,
    },
  });
  const emailOf = (body: unknown): string => String((body as { email?: unknown } | null)?.email ?? "").toLowerCase();

  typed.post("/auth/login", { schema: { body: LoginRequest, response: { 200: Session } }, config: limit(10, emailOf) }, async (request) => {
    const result = await gotrue.passwordLogin(request.body.email, request.body.password);
    if (result === "invalid_credentials") throw new AppError("unauthenticated", BAD_LOGIN);
    return toSession(result);
  });

  typed.post("/auth/refresh", { schema: { body: RefreshRequest, response: { 200: Session } }, config: limit(30, () => "refresh") }, async (request) => {
    const result = await gotrue.refresh(request.body.refreshToken);
    if (result === "invalid") throw new AppError("unauthenticated", "Please sign in again.");
    return toSession(result);
  });

  typed.post("/auth/logout", { preHandler: app.authenticate, schema: { response: { 204: z.null() } } }, async (request, reply) => {
    if (request.bearerToken) await gotrue.logout(request.bearerToken);
    return reply.status(204).send(null);
  });

  // Always 202, whether or not the address has an account.
  typed.post("/auth/recover", { schema: { body: RecoverRequest, response: { 202: z.object({ status: z.literal("accepted") }) } }, config: limit(5, emailOf) }, async (request, reply) => {
    await gotrue.recover(request.body.email, resetUrl);
    return reply.status(202).send({ status: "accepted" as const });
  });

  typed.post("/auth/reset", { schema: { body: ResetPasswordRequest, response: { 204: z.null() } }, config: limit(10, () => "reset") }, async (request, reply) => {
    const result = await gotrue.updatePassword(request.body.accessToken, request.body.newPassword);
    if (result === "invalid_token") throw new AppError("unauthenticated", "That link is no longer valid. Ask for a new one.");
    if (result === "weak_password") throw new AppError("validation_failed", "Choose a longer or less common password.");
    return reply.status(204).send(null);
  });
};
