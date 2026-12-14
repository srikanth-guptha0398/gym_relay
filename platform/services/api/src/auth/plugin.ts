import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import fp from "fastify-plugin";
import { AppError } from "../errors.js";
import type { TokenVerifier } from "./tokens.js";

export interface Identity {
  userId: string;
  email: string | null;
}

declare module "fastify" {
  interface FastifyRequest {
    /** Set by `authenticate`; null on public routes. */
    identity: Identity | null;
    /** The raw bearer token, kept only so logout can hand it to the sign-in service. Never logged. */
    bearerToken: string | null;
  }
  interface FastifyInstance {
    authenticate: (request: FastifyRequest, reply: FastifyReply) => Promise<void>;
  }
}

const BEARER = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/;

/**
 * Adds `app.authenticate`, a pre-handler that turns "Authorization: Bearer <token>" into `request.identity`, or answers 401.
 * Every failure looks the same, so the response never hints at what was wrong with the token.
 */
export const authPlugin = fp<{ verifier: TokenVerifier }>(async (app: FastifyInstance, { verifier }) => {
  app.decorateRequest("identity", null);
  app.decorateRequest("bearerToken", null);
  app.decorate("authenticate", async (request: FastifyRequest) => {
    const header = request.headers.authorization;
    const match = typeof header === "string" ? BEARER.exec(header) : null;
    const verified = match?.[1] ? await verifier.verify(match[1]) : null;
    if (!verified || !match?.[1]) throw new AppError("unauthenticated", "Please sign in again.");
    request.identity = verified;
    request.bearerToken = match[1];
  });
});
