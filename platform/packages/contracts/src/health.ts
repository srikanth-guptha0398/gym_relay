import { z } from "zod";

/** Liveness: the process is up. Says nothing about dependencies. */
export const LiveResponse = z.object({ status: z.literal("ok") });
export type LiveResponse = z.infer<typeof LiveResponse>;

/** Readiness: dependencies are reachable. Public, so it carries no versions, hosts or other internals. */
export const ReadyResponse = z.object({
  status: z.enum(["ready", "degraded"]),
  checks: z.object({ database: z.enum(["up", "down"]) }),
});
export type ReadyResponse = z.infer<typeof ReadyResponse>;
