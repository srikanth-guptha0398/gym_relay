import { describe, expect, it } from "vitest";
import { ErrorEnvelope, ReadyResponse } from "../src/index.js";

describe("error envelope", () => {
  it("accepts a validation error with details", () => {
    const parsed = ErrorEnvelope.safeParse({
      error: { code: "validation_failed", message: "Check the highlighted fields.", requestId: "r-1", details: { field: "email" } },
    });
    expect(parsed.success).toBe(true);
  });

  it("rejects an unknown code so clients never see an undocumented one", () => {
    const parsed = ErrorEnvelope.safeParse({ error: { code: "oops", message: "x", requestId: "r-1" } });
    expect(parsed.success).toBe(false);
  });

  it("requires a request id", () => {
    expect(ErrorEnvelope.safeParse({ error: { code: "internal", message: "x" } }).success).toBe(false);
  });
});

describe("readiness response", () => {
  it("does not allow extra internals to be declared as part of the contract", () => {
    const shape = Object.keys(ReadyResponse.shape.checks.shape);
    expect(shape).toEqual(["database"]);
  });
});
