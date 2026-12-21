import { spawnSync } from "node:child_process";

const packageManager = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const checks = ["style", "lint", "format:check", "typecheck"];

for (const check of checks) {
  const result = spawnSync(packageManager, [check], { stdio: "inherit" });
  if (result.error) {
    console.error(`Impossible d'exécuter pnpm ${check}: ${result.error.message}`);
    process.exitCode = 1;
    break;
  }
  if (result.status !== 0) {
    process.exitCode = result.status ?? 1;
    break;
  }
}
