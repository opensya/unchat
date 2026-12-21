import { resolve } from "node:path";

import { defineConfig } from "vitest/config";

/** Rejoue des tests contre une copie vulnérable de ts-mls : voir tests-vulnerable/. */
export default defineConfig({
  resolve: {
    alias: {
      "ts-mls": resolve("node_modules/.cache/ts-mls-vulnerable/ts-mls/dist/src/index.js"),
    },
  },
  test: {
    include: ["tests-vulnerable/**/*.test.ts"],
    environment: "node",
    globalSetup: ["tests-vulnerable/build-vulnerable-ts-mls.ts"],
  },
});
