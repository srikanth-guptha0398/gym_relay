/**
 * Reads the expiry (seconds since the epoch) from a JWT without verifying it. Only used to decide when to refresh a
 * session; the API verifies every token properly on every request. Returns null if the token is not readable.
 */
export function expiryOf(token: string | undefined | null): number | null {
  if (!token) return null;
  const payload = token.split(".")[1];
  if (!payload) return null;
  try {
    const json = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as { exp?: unknown };
    return typeof json.exp === "number" && Number.isFinite(json.exp) ? json.exp : null;
  } catch {
    return null;
  }
}
