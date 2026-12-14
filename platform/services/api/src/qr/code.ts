import { createHmac, hkdfSync, timingSafeEqual } from "node:crypto";
import { QR_WINDOW_SECONDS } from "@gymrelay/contracts";

/**
 * The rotating attendance QR, as specified in docs/specs/rotating-qr.md. A code is a short proof, tied to one membership,
 * that changes every 30 seconds. The server derives each member's key from one master key; the member's phone is given
 * only its own derived key and makes codes offline. This file is the reference implementation: the Android and iOS code
 * must produce exactly the same codes (shared/src/commonTest/.../QrVectors.kt, generated from the same test vectors).
 */

const PREFIX = Buffer.from("GRQ1", "ascii");
const INFO_PREFIX = Buffer.from("gymrelay-qr-v1", "ascii");
export const TAG_BYTES = 10;
export const PUBLIC_ID_BYTES = 16;
const PAYLOAD = /^GR1\.([A-Za-z0-9_-]{22})\.([A-Za-z0-9_-]{14})$/;

/** The 16 bytes of a membership's public id, from its UUID text. */
export const publicIdBytes = (uuid: string): Buffer => Buffer.from(uuid.replace(/-/g, ""), "hex");

/** HKDF-SHA256 of the master key, with the membership's public id and key version as context. Version bumps revoke old keys. */
export function deriveMemberKey(masterKey: Buffer, publicId: Buffer, keyVersion: number): Buffer {
  const version = Buffer.alloc(4);
  version.writeUInt32BE(keyVersion);
  return Buffer.from(hkdfSync("sha256", masterKey, Buffer.alloc(0), Buffer.concat([INFO_PREFIX, publicId, version]), 32));
}

export const windowOf = (unixSeconds: number): number => Math.floor(unixSeconds / QR_WINDOW_SECONDS);

/** The 10-byte proof for one membership in one 30-second window. */
export function codeTag(memberKey: Buffer, publicId: Buffer, window: number): Buffer {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(window));
  return createHmac("sha256", memberKey).update(Buffer.concat([PREFIX, publicId, counter])).digest().subarray(0, TAG_BYTES);
}

/** The text inside the QR: "GR1.<public id>.<proof>", about 45 characters. */
export function makePayload(memberKey: Buffer, publicId: Buffer, window: number): string {
  return `GR1.${publicId.toString("base64url")}.${codeTag(memberKey, publicId, window).toString("base64url")}`;
}

export interface ParsedPayload {
  publicId: Buffer;
  tag: Buffer;
}

/** Strict parse. Anything that is not exactly the expected shape is null; nothing about why is revealed. */
export function parsePayload(text: string): ParsedPayload | null {
  const match = PAYLOAD.exec(text);
  if (!match?.[1] || !match[2]) return null;
  const publicId = Buffer.from(match[1], "base64url");
  const tag = Buffer.from(match[2], "base64url");
  if (publicId.length !== PUBLIC_ID_BYTES || tag.length !== TAG_BYTES) return null;
  return { publicId, tag };
}

/**
 * Checks a code against the windows just before, at and just after `nowSeconds` (so a code is accepted for about 90
 * seconds, which absorbs clock differences between phones). Compares in constant time and always checks all three, so
 * timing reveals nothing. Returns the window that matched, or null.
 */
export function verifyTag(memberKey: Buffer, publicId: Buffer, tag: Buffer, nowSeconds: number): number | null {
  const current = windowOf(nowSeconds);
  let matched: number | null = null;
  for (const window of [current - 1, current, current + 1]) {
    if (window < 0) continue;
    if (timingSafeEqual(codeTag(memberKey, publicId, window), tag) && matched === null) matched = window;
  }
  return matched;
}
