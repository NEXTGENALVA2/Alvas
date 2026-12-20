import { defineConfig } from "vitest/config";

export default defineConfig({
  // The built-in database takes one connection at a time, so files run one after another.
  test: { include: ["test/**/*.test.ts"], fileParallelism: false, testTimeout: 20_000, hookTimeout: 60_000 },
});
