import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts", "packages/**/tests/**/*.test.ts"],
    exclude: ["tests/browser/**", "node_modules/**", "dist/**"],
    testTimeout: 10_000,
    hookTimeout: 10_000,
    pool: "forks",
    unstubEnvs: true,
    unstubGlobals: true,
    clearMocks: true,
    restoreMocks: true,
    coverage: {
      provider: "v8",
      reporter: ["text", "json", "html"],
      reportsDirectory: "coverage",
      exclude: ["**/*.d.ts", "tests/**", "packages/**/src/index.ts"],
    },
  },
});
