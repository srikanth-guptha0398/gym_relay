import { describe, expect, it } from "vitest";
import { checkBrandColor, contrastRatio, parseHex } from "../src/index.js";

const ratio = (a: string, b: string) => contrastRatio(parseHex(a)!, parseHex(b)!);

// The same reference values as the Kotlin tests (shared/.../branding/ContrastTest.kt): the two must never drift apart.
describe("contrast (same reference values as the apps)", () => {
  it("matches the known points", () => {
    expect(ratio("#000000", "#FFFFFF")).toBeCloseTo(21, 2);
    expect(ratio("#3366CC", "#3366CC")).toBeCloseTo(1, 2);
    expect(ratio("#767676", "#FFFFFF")).toBeCloseTo(4.54, 2);
    expect(ratio("#777777", "#FFFFFF")).toBeCloseTo(4.48, 2);
    expect(ratio("#949494", "#FFFFFF")).toBeCloseTo(3.03, 2);
  });
  it("does not depend on order", () => expect(ratio("#123456", "#F0F0F0")).toBe(ratio("#F0F0F0", "#123456")));
  it("parses both spellings and rejects everything else", () => {
    expect(parseHex("1a2b3c")).toEqual(parseHex("#1A2B3C"));
    for (const bad of ["", "#", "#fff", "#12345", "#1234567", "#GG0000", "red", "#12345678", "0x112233"]) expect(parseHex(bad), bad).toBeNull();
  });
});

describe("brand colour check", () => {
  it("accepts the default teal and a warm amber", () => {
    expect(checkBrandColor("#4FD1C5")?.ok).toBe(true);
    expect(checkBrandColor("#FFB020")?.ok).toBe(true);
  });
  it("picks a readable label colour", () => {
    expect(checkBrandColor("#4FD1C5")?.labelColor).toBe("#0B0F14");
    expect(checkBrandColor("#7C3AED")?.labelColor).toBe("#FFFFFF");
  });
  it("refuses a colour that vanishes on the dark background", () => {
    expect(checkBrandColor("#0B0F14")).toMatchObject({ ok: false, problems: expect.arrayContaining(["too_dark_for_background"]) });
    expect(checkBrandColor("#101820")?.ok).toBe(false);
  });
  it("refuses a mid colour where neither white nor dark text reaches 4.5:1", () => {
    const mid = checkBrandColor("#787878");
    expect(mid?.ok).toBe(false);
    expect(mid?.problems).toContain("label_unreadable");
    expect(mid?.bestLabel).toBeLessThan(4.5);
  });
  it("accepts mid grey #808080, which a dark label can still carry", () => expect(checkBrandColor("#808080")?.ok).toBe(true));
  it("returns null for a malformed colour", () => expect(checkBrandColor("nope")).toBeNull());
});
