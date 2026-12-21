import { spawnSync } from "node:child_process";

const packageManager = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const checks = ["style", "lint", "format:check"];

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

const typecheck = spawnSync(packageManager, ["exec", "tsc", "-b", "--pretty", "false"], {
  stdio: "inherit",
});
if (typecheck.error) {
  console.error(`Impossible d'exécuter le typecheck : ${typecheck.error.message}`);
  process.exitCode = 1;
} else if (typecheck.status !== 0) {
  process.exitCode = typecheck.status ?? 1;
}
