import { ErrorEnvelope } from "@gymrelay/contracts";
import type { ZodType } from "zod";

/** The outcome of a call to the API. Never throws: a failure is a value the page can show. */
export type ApiResult<T> = { ok: true; data: T; status: number } | { ok: false; status: number; code: string; message: string; details: Record<string, unknown> | undefined };

export interface CallOptions<T> {
  method?: "GET" | "POST" | "PATCH" | "PUT" | "DELETE";
  body?: unknown;
  token?: string | null | undefined;
  schema?: ZodType<T>;
  baseUrl: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

const UNAVAILABLE = { status: 0, code: "unavailable", message: "The service is not reachable right now. Try again in a moment." } as const;

/**
 * Calls the GymRelay API. 2xx answers are checked against the shared contract; error answers are read as the API's
 * error envelope. A dead network or a malformed answer becomes an "unavailable" result rather than an exception.
 */
export async function callApi<T>(path: string, options: CallOptions<T>): Promise<ApiResult<T>> {
  const doFetch = options.fetchImpl ?? fetch;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? 10_000);
  try {
    const response = await doFetch(`${options.baseUrl.replace(/\/+$/, "")}${path}`, {
      method: options.method ?? "GET",
      headers: {
        ...(options.token ? { authorization: `Bearer ${options.token}` } : {}),
        ...(options.body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      cache: "no-store",
      signal: controller.signal,
    });
    const text = await response.text();
    let json: unknown = null;
    if (text.length > 0) {
      try {
        json = JSON.parse(text);
      } catch {
        return { ok: false, ...UNAVAILABLE, details: undefined };
      }
    }
    if (response.ok) {
      if (!options.schema) return { ok: true, data: json as T, status: response.status };
      const parsed = options.schema.safeParse(json);
      return parsed.success ? { ok: true, data: parsed.data, status: response.status } : { ok: false, ...UNAVAILABLE, details: undefined };
    }
    const envelope = ErrorEnvelope.safeParse(json);
    if (envelope.success) {
      return { ok: false, status: response.status, code: envelope.data.error.code, message: envelope.data.error.message, details: envelope.data.error.details };
    }
    return { ok: false, status: response.status, code: "internal", message: "Something went wrong. Try again.", details: undefined };
  } catch {
    return { ok: false, ...UNAVAILABLE, details: undefined };
  } finally {
    clearTimeout(timer);
  }
}
