import { createHash, randomBytes } from "node:crypto";

/** 32 random bytes as 43 URL-safe characters: 256 bits, so a link cannot be guessed. */
export function newInviteToken(): string {
  return randomBytes(32).toString("base64url");
}

/** Only this hash is stored, so a database leak cannot be turned into working invitation links. */
export function hashInviteToken(token: string): Buffer {
  return createHash("sha256").update(token, "utf8").digest();
}

export const INVITATION_DAYS = 7;
