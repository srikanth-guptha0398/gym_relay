import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { SAMPLES, samplesToKotlin } from "../src/contract-samples.js";

describe("contract samples for the apps", () => {
  it("every sample matches the shared contract", () => {
    for (const sample of SAMPLES) expect(sample.schema.safeParse(sample.value).success, sample.name).toBe(true);
  });
  it("the Kotlin file the apps test against is up to date (run pnpm samples if this fails)", () => {
    const onDisk = readFileSync(join(import.meta.dirname, "../../../../shared/src/commonTest/kotlin/app/gymrelay/shared/api/ApiSamples.kt"), "utf8");
    expect(onDisk).toBe(samplesToKotlin());
  });
});
