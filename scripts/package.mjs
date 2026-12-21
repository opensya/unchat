import { mkdir, rm } from "node:fs/promises";
import { resolve } from "node:path";
import { spawnSync } from "node:child_process";

const packageManager = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const outputDirectory = resolve("artifacts/packages");
const packages = ["@unchatjs/shared", "@unchatjs/client", "@unchatjs/server"];

await rm(outputDirectory, { force: true, recursive: true });
await mkdir(outputDirectory, { recursive: true });

run(["run", "build"]);

for (const packageName of packages) {
  run(["--filter", packageName, "pack", "--pack-destination", outputDirectory]);
}

console.log(`Archives npm générées dans ${outputDirectory}.`);

function run(argumentsList) {
  const result = spawnSync(packageManager, argumentsList, { stdio: "inherit" });

  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }

  if (result.status !== 0) process.exit(result.status ?? 1);
}
