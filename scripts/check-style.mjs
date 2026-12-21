import { readdir, readFile } from "node:fs/promises";
import { join, relative } from "node:path";

const root = process.cwd();
const extensions = new Set([
  ".cjs",
  ".js",
  ".json",
  ".jsonc",
  ".mjs",
  ".md",
  ".ts",
  ".tsx",
  ".yaml",
  ".yml",
]);
const ignoredDirectories = new Set([".git", ".pnpm-store", "coverage", "dist", "node_modules"]);
const violations = [];

await visit(root);

if (violations.length > 0) {
  for (const violation of violations) console.error(violation);
  process.exitCode = 1;
}

async function visit(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    if (entry.isDirectory()) {
      if (!ignoredDirectories.has(entry.name)) await visit(join(directory, entry.name));
      continue;
    }

    if (!extensions.has(extensionOf(entry.name))) continue;
    const file = join(directory, entry.name);
    const content = await readFile(file, "utf8");

    if (/\r\n/u.test(content))
      violations.push(`${relative(root, file)}: CRLF interdit, utiliser LF.`);
    if (/\n{3,}/u.test(content))
      violations.push(`${relative(root, file)}: lignes vides successives interdites.`);
    if (extensionOf(entry.name) !== ".md" && /[ \t]+\n/u.test(content))
      violations.push(`${relative(root, file)}: espaces en fin de ligne interdits.`);
  }
}

function extensionOf(file) {
  const extension = file.slice(file.lastIndexOf("."));
  return extension === file ? "" : extension;
}
