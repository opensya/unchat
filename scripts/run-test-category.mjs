import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { spawnSync } from "node:child_process";

const category = process.argv[2];
const allowedCategories = new Set([
  "unit",
  "integration",
  "conformance",
  "interop",
  "security",
  "multi-runtime",
]);

if (!category || !allowedCategories.has(category)) {
  console.error(`Catégorie inconnue. Valeurs acceptées : ${[...allowedCategories].join(", ")}`);
  process.exit(2);
}

const directory = join("tests", category);
const testFiles = await findTestFiles(directory);

if (testFiles.length === 0) {
  console.error(`[NON IMPLÉMENTÉE] Aucun test trouvé dans ${directory}/`);
  process.exit(2);
}

const command = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const result = spawnSync(
  command,
  ["exec", "vitest", "run", "--config", "vitest.config.ts", directory],
  {
    stdio: "inherit",
  },
);
process.exitCode = result.status ?? 1;

async function findTestFiles(currentDirectory) {
  const entries = await readdir(currentDirectory, { withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const path = join(currentDirectory, entry.name);
    if (entry.isDirectory()) files.push(...(await findTestFiles(path)));
    else if (/\.(test|spec)\.[cm]?[jt]sx?$/u.test(entry.name)) files.push(path);
  }

  return files;
}
