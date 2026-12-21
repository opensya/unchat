/**
 * Prépare une copie VOLONTAIREMENT VULNÉRABLE de ts-mls, dans node_modules/.cache (jamais
 * commitée, le vrai paquet n'est pas modifié) :
 *   - l'émetteur n'ajoute plus d'UpdatePath à un commit de retrait ;
 *   - le récepteur n'exige plus ce chemin.
 * Elle sert à vérifier que l'adaptateur ne se fie pas aveuglément au moteur.
 */
import {
  cpSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";

export const VULNERABLE_DIR = resolve("node_modules/.cache/ts-mls-vulnerable");

function packageRoot(): string {
  let directory = dirname(realpathSync(createRequire(import.meta.url).resolve("ts-mls")));
  while (!existsSync(join(directory, "package.json"))) directory = dirname(directory);
  return directory;
}

/**
 * Donne à la copie l'accès aux dépendances de ts-mls (@noble/*, @hpke/*). Avec pnpm elles sont
 * réparties entre le dossier du paquet et `.pnpm/node_modules` : on les regroupe par liens.
 */
function linkDependencies(root: string, target: string): void {
  mkdirSync(target, { recursive: true });
  const sources = [dirname(root), join(dirname(dirname(dirname(root))), "node_modules")];

  const link = (from: string, to: string) => {
    if (!existsSync(to)) symlinkSync(from, to, "dir");
  };

  for (const source of sources.filter((dir) => existsSync(dir))) {
    for (const entry of readdirSync(source)) {
      if (entry === "ts-mls" || entry.startsWith(".")) continue;
      if (entry.startsWith("@")) {
        mkdirSync(join(target, entry), { recursive: true });
        for (const name of readdirSync(join(source, entry))) {
          link(join(source, entry, name), join(target, entry, name));
        }
      } else {
        link(join(source, entry), join(target, entry));
      }
    }
  }
}

function patch(file: string, before: string, after: string): void {
  const source = readFileSync(file, "utf8");
  if (!source.includes(before)) {
    throw new Error(
      `ts-mls a changé (${file}) : adapter tests-vulnerable/build-vulnerable-ts-mls.ts.\\n` +
        `Motif introuvable : ${before.trim()}`,
    );
  }
  writeFileSync(file, source.replace(before, after));
}

export default function setup(): void {
  const root = packageRoot();

  rmSync(VULNERABLE_DIR, { recursive: true, force: true });
  mkdirSync(VULNERABLE_DIR, { recursive: true });
  cpSync(root, join(VULNERABLE_DIR, "ts-mls"), { recursive: true });
  linkDependencies(root, join(VULNERABLE_DIR, "node_modules"));

  const dist = join(VULNERABLE_DIR, "ts-mls", "dist", "src");
  patch(
    join(dist, "createCommit.js"),
    "const needsUpdatePath = res.needsUpdatePath || options.leafNodePatch !== undefined;",
    "const needsUpdatePath = false; // [copie vulnérable]",
  );
  patch(
    join(dist, "processMessages.js"),
    `if (result.needsUpdatePath && content.commit.path === undefined)
        throw new ValidationError("Update path is required");`,
    "// [copie vulnérable] le chemin n'est plus exigé",
  );
}
