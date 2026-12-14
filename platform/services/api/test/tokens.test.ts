import { randomUUID } from "node:crypto";
import { generateKeyPair, SignJWT, type CryptoKey } from "jose";
import { beforeAll, describe, expect, it } from "vitest";
import { createTokenVerifier, type TokenVerifier } from "../src/auth/tokens.js";

const ISSUER = "http://127.0.0.1:54321/auth/v1";
const AUDIENCE = "authenticated";

let signing: CryptoKey;
let otherSigning: CryptoKey;
let verifier: TokenVerifier;
const user = randomUUID();

const claims = (extra: Record<string, unknown> = {}) => ({ role: "authenticated", email: "Person@Example.test", ...extra });
async function sign(payload: Record<string, unknown>, options: { key?: CryptoKey; issuer?: string; audience?: string; expires?: string | number; subject?: string | null; alg?: string } = {}): Promise<string> {
  let jwt = new SignJWT(payload).setProtectedHeader({ alg: options.alg ?? "ES256", kid: "k1" }).setIssuedAt().setIssuer(options.issuer ?? ISSUER).setAudience(options.audience ?? AUDIENCE).setExpirationTime(options.expires ?? "1h");
  if (options.subject !== null) jwt = jwt.setSubject(options.subject ?? user);
  return jwt.sign(options.key ?? signing);
}
const b64 = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");

beforeAll(async () => {
  // The verifier trusts exactly one public key; a token signed with any other key must be refused.
  const trusted = await generateKeyPair("ES256");
  signing = trusted.privateKey;
  otherSigning = (await generateKeyPair("ES256")).privateKey;
  verifier = createTokenVerifier({ issuer: ISSUER, audience: AUDIENCE, keys: async () => trusted.publicKey });
});

describe("access token verification", () => {
  it("accepts a good token and returns the user id and a lower-cased email", async () => {
    expect(await verifier.verify(await sign(claims()))).toEqual({ userId: user, email: "person@example.test" });
  });

  it("lower-cases an upper-case subject so one person has one identity", async () => {
    expect((await verifier.verify(await sign(claims(), { subject: user.toUpperCase() })))?.userId).toBe(user);
  });

  it("accepts a token with no email claim", async () => {
    expect(await verifier.verify(await sign({ role: "authenticated" }))).toEqual({ userId: user, email: null });
  });

  const refused: [string, () => Promise<string>][] = [
    ["an expired token", () => sign(claims(), { expires: Math.floor(Date.now() / 1000) - 3600 })],
    ["the wrong issuer", () => sign(claims(), { issuer: "https://evil.example/auth/v1" })],
    ["the wrong audience", () => sign(claims(), { audience: "something-else" })],
    ["a signature from a key we do not trust", () => sign(claims(), { key: otherSigning })],
    ["the anonymous role", () => sign({ role: "anon" })],
    ["the service role", () => sign({ role: "service_role" })],
    ["no role", () => sign({})],
    ["a subject that is not a UUID", () => sign(claims(), { subject: "admin" })],
    ["a subject with SQL in it", () => sign(claims(), { subject: "'; drop table core.gym; --" })],
    ["no subject at all", () => sign(claims(), { subject: null })],
  ];
  for (const [name, make] of refused) {
    it(`refuses ${name}`, async () => {
      expect(await verifier.verify(await make())).toBeNull();
    });
  }

  it("refuses a token signed with a shared secret (HS256), even with the right claims", async () => {
    const token = await new SignJWT(claims()).setProtectedHeader({ alg: "HS256" }).setSubject(user).setIssuer(ISSUER).setAudience(AUDIENCE).setIssuedAt().setExpirationTime("1h").sign(new TextEncoder().encode("super-secret-jwt-token-with-at-least-32-characters-long"));
    expect(await verifier.verify(token)).toBeNull();
  });

  it("refuses an unsigned token (alg none)", async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = `${b64({ alg: "none", typ: "JWT" })}.${b64({ ...claims(), sub: user, iss: ISSUER, aud: AUDIENCE, iat: now, exp: now + 3600 })}.`;
    expect(await verifier.verify(token)).toBeNull();
  });

  it("refuses a token whose payload was changed after signing", async () => {
    const token = await sign(claims());
    const [header, , signature] = token.split(".");
    const now = Math.floor(Date.now() / 1000);
    const forged = `${header}.${b64({ ...claims(), sub: randomUUID(), iss: ISSUER, aud: AUDIENCE, iat: now, exp: now + 3600 })}.${signature}`;
    expect(await verifier.verify(forged)).toBeNull();
  });

  it("refuses garbage, empty and oversized input without throwing", async () => {
    for (const bad of ["", "x", "a.b.c", "....", "Bearer abc", "ey" + "A".repeat(9_000)]) {
      expect(await verifier.verify(bad), bad.slice(0, 12)).toBeNull();
    }
  });
});
