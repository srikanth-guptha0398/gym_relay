import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { codeTag, deriveMemberKey, makePayload, parsePayload, publicIdBytes, verifyTag, windowOf } from "../src/qr/code.js";
import { buildVectors, MASTER_KEY_HEX, selfCheck, toKotlin } from "../src/qr/vectors.js";

const repo = join(import.meta.dirname, "../../../..");
const master = Buffer.from(MASTER_KEY_HEX, "hex");
const id = publicIdBytes("00112233-4455-6677-8899-aabbccddeeff");
const key = deriveMemberKey(master, id, 1);
const W = 60_000_000;
const at = (window: number, offset = 0) => window * 30 + offset;
const checks = (payload: string, seconds: number, k = key): number | null => {
  const parsed = parsePayload(payload);
  return parsed ? verifyTag(k, parsed.publicId, parsed.tag, seconds) : null;
};

describe("shared test vectors", () => {
  it("are exactly what the reference code generates today (the files on disk are not stale)", () => {
    const fresh = buildVectors();
    expect(JSON.parse(readFileSync(join(repo, "platform/packages/contracts/vectors/rotating-qr.json"), "utf8"))).toEqual(fresh);
    expect(readFileSync(join(repo, "shared/src/commonTest/kotlin/app/gymrelay/shared/qr/QrVectors.kt"), "utf8")).toBe(toKotlin(fresh));
  });
  it("each verify at their own window", () => expect(selfCheck(buildVectors())).toBe(true));
  it("are accepted and refused at the documented moments", () => {
    const { acceptance, vectors } = buildVectors();
    const v = vectors.find((x) => x.name === acceptance.vector);
    if (!v) throw new Error("vector missing");
    const k = Buffer.from(v.keyHex, "hex");
    for (const s of acceptance.acceptAtSeconds) expect(checks(v.payload, s, k), `accept at ${s}`).toBe(v.window);
    for (const s of acceptance.rejectAtSeconds) expect(checks(v.payload, s, k), `reject at ${s}`).toBeNull();
  });
});

describe("rotating QR codes", () => {
  it("make a short, fixed-shape payload with no personal data", () => {
    const payload = makePayload(key, id, W);
    expect(payload).toMatch(/^GR1\.[A-Za-z0-9_-]{22}\.[A-Za-z0-9_-]{14}$/);
    expect(payload).toHaveLength(41);
    expect(payload).not.toContain("00112233");
  });

  it("change every 30 seconds and not before", () => {
    expect(windowOf(at(W))).toBe(W);
    expect(windowOf(at(W, 29))).toBe(W);
    expect(windowOf(at(W, 30))).toBe(W + 1);
    expect(makePayload(key, id, W)).not.toBe(makePayload(key, id, W + 1));
    expect(makePayload(key, id, W)).toBe(makePayload(key, id, W));
  });

  it("are accepted for the window before, at and after the check, and then stop", () => {
    const code = makePayload(key, id, W);
    expect(checks(code, at(W, -1))).toBe(W); // made for the next window
    expect(checks(code, at(W, 15))).toBe(W);
    expect(checks(code, at(W, 59))).toBe(W); // still the following window
    expect(checks(code, at(W, 60))).toBeNull();
    expect(checks(code, at(W, -31))).toBeNull();
  });

  it("do not work for another member, or after the key is rotated", () => {
    const code = makePayload(key, id, W);
    const other = publicIdBytes("f47ac10b-58cc-4372-a567-0e02b2c3d479");
    expect(verifyTag(deriveMemberKey(master, other, 1), other, parsePayload(code)?.tag as Buffer, at(W))).toBeNull();
    expect(checks(code, at(W), deriveMemberKey(master, id, 2))).toBeNull();
    expect(checks(code, at(W), deriveMemberKey(randomBytes(32), id, 1))).toBeNull();
  });

  it("cannot be made for one member with another member's key", () => {
    const other = publicIdBytes("f47ac10b-58cc-4372-a567-0e02b2c3d479");
    const forged = makePayload(deriveMemberKey(master, other, 1), id, W); // right id, wrong key
    expect(checks(forged, at(W))).toBeNull();
  });

  it("are refused when any character is changed", () => {
    const code = makePayload(key, id, W);
    const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
    const tagStart = code.lastIndexOf(".") + 1;
    for (let i = tagStart; i < code.length; i++) {
      const replacement = alphabet[(alphabet.indexOf(code[i] as string) + 1) % alphabet.length] as string;
      const tampered = code.slice(0, i) + replacement + code.slice(i + 1);
      // The last base64 character carries only 2 bits for 10 bytes; a change there may decode to the same bytes, which is harmless.
      if (parsePayload(tampered)?.tag.equals(parsePayload(code)?.tag as Buffer)) continue;
      expect(checks(tampered, at(W)), `char ${i}`).toBeNull();
    }
  });

  it("parse strictly", () => {
    const good = makePayload(key, id, W);
    expect(parsePayload(good)).not.toBeNull();
    const bad = [
      "",
      "GR1",
      good.replace("GR1", "GR2"),
      good.replace("GR1", "gr1"),
      ` ${good}`,
      `${good} `,
      `${good}\n`,
      `${good}.`,
      `${good}A`,
      good.slice(0, -1),
      good.replace(".", ":"),
      `GR1.${"A".repeat(22)}.${"B".repeat(13)}`,
      `GR1.${"A".repeat(21)}.${"B".repeat(14)}`,
      "GR1.not+base64/chars==.xxxxxxxxxxxxxx",
      "a".repeat(5000),
    ];
    for (const text of bad) expect(parsePayload(text), JSON.stringify(text.slice(0, 40))).toBeNull();
  });

  it("derive different keys for different versions, memberships and masters, and the same key every time", () => {
    const a = deriveMemberKey(master, id, 1);
    expect(deriveMemberKey(master, id, 1).equals(a)).toBe(true);
    expect(deriveMemberKey(master, id, 2).equals(a)).toBe(false);
    expect(deriveMemberKey(master, publicIdBytes("f47ac10b-58cc-4372-a567-0e02b2c3d479"), 1).equals(a)).toBe(false);
    expect(deriveMemberKey(Buffer.alloc(32, 9), id, 1).equals(a)).toBe(false);
    expect(a).toHaveLength(32);
  });

  it("keep working beyond a 32-bit window counter", () => {
    const big = 8_589_934_592;
    expect(codeTag(key, id, big)).toHaveLength(10);
    expect(codeTag(key, id, big).equals(codeTag(key, id, 0))).toBe(false);
    expect(checks(makePayload(key, id, big), at(big, 5))).toBe(big);
  });

  it("never match before the epoch", () => {
    expect(checks(makePayload(key, id, 0), -100)).toBeNull();
    expect(checks(makePayload(key, id, 0), 10)).toBe(0);
  });
});
