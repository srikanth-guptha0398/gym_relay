// Copies the QR decoder's WebAssembly file into /public so the browser loads it from this site, not from a public CDN
// (the library's default). Run before dev and build.
import { copyFileSync, existsSync, mkdirSync, realpathSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
// With pnpm, the library's own dependencies sit next to it inside the store, so start from where it really lives.
const detector = realpathSync(join(here, "../node_modules/barcode-detector"));
const source = join(dirname(detector), "zxing-wasm/dist/reader/zxing_reader.wasm");
if (!existsSync(source)) {
  process.stderr.write(`zxing_reader.wasm not found at ${source}\n`);
  process.exit(1);
}
mkdirSync(join(here, "../public"), { recursive: true });
copyFileSync(source, join(here, "../public/zxing_reader.wasm"));
process.stdout.write("Copied zxing_reader.wasm to public/\n");
