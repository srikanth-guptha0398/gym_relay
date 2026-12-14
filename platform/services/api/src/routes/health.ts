import { LiveResponse, ReadyResponse } from "@gymrelay/contracts";
import type { FastifyPluginAsync } from "fastify";
import type { ZodTypeProvider } from "fastify-type-provider-zod";
import type { Db } from "../db.js";

/** Public probes. They disclose no versions, hostnames, credentials or personal data. */
export const healthRoutes: FastifyPluginAsync<{ db: Db }> = async (app, { db }) => {
  const typed = app.withTypeProvider<ZodTypeProvider>();

  typed.get("/health/live", { schema: { response: { 200: LiveResponse } }, config: { rateLimit: false } }, async () => ({
    status: "ok" as const,
  }));

  typed.get(
    "/health/ready",
    { schema: { response: { 200: ReadyResponse, 503: ReadyResponse } }, config: { rateLimit: false } },
    async (_request, reply) => {
      const up = await db.ping();
      const body = { status: up ? ("ready" as const) : ("degraded" as const), checks: { database: up ? ("up" as const) : ("down" as const) } };
      return reply.status(up ? 200 : 503).send(body);
    },
  );
};
