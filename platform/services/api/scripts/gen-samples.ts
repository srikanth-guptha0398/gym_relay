// Regenerates the Kotlin test samples from the contract. Run: pnpm samples
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { samplesToKotlin } from "../src/contract-samples.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
const target = join(root, "shared/src/commonTest/kotlin/app/gymrelay/shared/api/ApiSamples.kt");
mkdirSync(dirname(target), { recursive: true });
writeFileSync(target, samplesToKotlin());
process.stdout.write(`Wrote ${target.replace(root + "/", "")}\n`);
