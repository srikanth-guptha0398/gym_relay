import { defineConfig } from "vitest/config";

export default defineConfig({
  // `server-only` throws outside Next's server build; tests of server code swap in an empty module.
  test: { include: ["test/**/*.test.ts", "test/**/*.test.tsx"], alias: { "server-only": new URL("./test/server-only-stub.ts", import.meta.url).pathname } },
});
