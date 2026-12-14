import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";

export interface VerifiedToken {
  userId: string;
  email: string | null;
}

export interface TokenVerifier {
  /** The identity in an access token, or null for any token that is not valid. Never says why. */
  verify(token: string): Promise<VerifiedToken | null>;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface TokenVerifierOptions {
  issuer: string;
  audience: string;
  /** Resolves the signing key for a token: the project's published public keys in production, a fixed key in tests. */
  keys: JWTVerifyGetKey;
}

/**
 * Checks an access token completely before the API trusts it: signature (asymmetric algorithms only, so a token signed
 * with a shared secret, or with no signature, is never accepted), issuer, audience, expiry, the "authenticated" role and
 * a UUID subject. A valid token proves who someone is; what they may do is decided from the database, never from claims.
 */
export function createTokenVerifier(options: TokenVerifierOptions): TokenVerifier {
  return {
    async verify(token) {
      if (token.length === 0 || token.length > 8_000) return null;
      try {
        const { payload } = await jwtVerify(token, options.keys, {
          issuer: options.issuer,
          audience: options.audience,
          algorithms: ["ES256", "RS256"],
          clockTolerance: 5,
        });
        if (payload.role !== "authenticated") return null;
        if (typeof payload.sub !== "string" || !UUID.test(payload.sub)) return null;
        return { userId: payload.sub.toLowerCase(), email: typeof payload.email === "string" ? payload.email.toLowerCase() : null };
      } catch {
        return null;
      }
    },
  };
}

/** The project's published public keys, fetched once and cached by jose, with a short cool-down between refetches. */
export function publishedKeys(supabaseUrl: string): JWTVerifyGetKey {
  return createRemoteJWKSet(new URL(`${supabaseUrl.replace(/\/+$/, "")}/auth/v1/.well-known/jwks.json`), {
    cooldownDuration: 30_000,
    timeoutDuration: 5_000,
  });
}
