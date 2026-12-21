import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { spawnSync } from "node:child_process";

const packageManager = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
const archiveDirectory = resolve("artifacts/packages");
const packageNames = ["@unchatjs/shared", "@unchatjs/client", "@unchatjs/server"];
const packageTestDirectory = await mkdtemp(join(tmpdir(), "unchat-package-test-"));

try {
  run(packageManager, ["run", "package"]);

  const packageJsonPath = join(packageTestDirectory, "package.json");
  await writeFile(
    packageJsonPath,
    `${JSON.stringify({ name: "unchat-external-package-test", private: true, type: "module" }, null, 2)}\n`,
  );

  const archives = await Promise.all(
    packageNames.map(async (packageName) => {
      const packageJson = JSON.parse(
        await readFile(join("packages", packageName.split("/").at(-1), "package.json"), "utf8"),
      );
      return join(
        archiveDirectory,
        `${packageJson.name.replace("@", "").replace("/", "-")}-${packageJson.version}.tgz`,
      );
    }),
  );

  await writeFile(
    packageJsonPath,
    `${JSON.stringify(
      {
        name: "unchat-external-package-test",
        private: true,
        type: "module",
      },
      null,
      2,
    )}\n`,
  );
  await writeFile(
    join(packageTestDirectory, "pnpm-workspace.yaml"),
    `packages: []\noverrides:\n  "@unchatjs/shared": "${archives[0]}"\n`,
  );

  run(
    packageManager,
    ["add", "--ignore-scripts", "--lockfile=false", archives[0]],
    packageTestDirectory,
  );
  run(
    packageManager,
    ["add", "--offline", "--ignore-scripts", "--lockfile=false", archives[1], archives[2]],
    packageTestDirectory,
  );
  run(
    process.execPath,
    [
      "--input-type=module",
      "--eval",
      'await Promise.all([import("@unchatjs/shared"), import("@unchatjs/client"), import("@unchatjs/server")]);',
    ],
    packageTestDirectory,
  );

  console.log("Installation externe et imports des trois packages validés.");
} finally {
  await rm(packageTestDirectory, { force: true, recursive: true });
}

function run(command, argumentsList, cwd = process.cwd()) {
  const result = spawnSync(command, argumentsList, { cwd, stdio: "inherit" });

  if (result.error) {
    console.error(result.error.message);
    process.exit(1);
  }

  if (result.status !== 0) process.exit(result.status ?? 1);
}
