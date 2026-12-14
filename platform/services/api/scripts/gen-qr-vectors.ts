// Regenerates the shared QR test vectors (JSON for the TypeScript side, Kotlin source for the apps' tests).
//   pnpm qr:vectors
import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildVectors, selfCheck, toKotlin } from "../src/qr/vectors.js";

const root = join(dirname(fileURLToPath(import.meta.url)), "../../../..");
const file = buildVectors();
if (!selfCheck(file)) throw new Error("the generated vectors do not verify against the reference implementation");
const jsonPath = join(root, "platform/packages/contracts/vectors/rotating-qr.json");
const kotlinPath = join(root, "shared/src/commonTest/kotlin/app/gymrelay/shared/qr/QrVectors.kt");
mkdirSync(dirname(jsonPath), { recursive: true });
mkdirSync(dirname(kotlinPath), { recursive: true });
writeFileSync(jsonPath, JSON.stringify(file, null, 2) + "\n");
writeFileSync(kotlinPath, toKotlin(file));
process.stdout.write(`Wrote ${jsonPath.replace(root + "/", "")}\nWrote ${kotlinPath.replace(root + "/", "")}\n`);
