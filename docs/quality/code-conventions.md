# Conventions de qualité du code

**Statut :** accepté  
**Issue :** [SPEC-007](https://github.com/opensya/unchat/issues/7)
**Dernière mise à jour :** 2026-12-21

## 1. Outils officiels

Le projet utilise :

- `oxlint` pour l'analyse statique JavaScript et TypeScript ;
- `oxfmt` pour le formatage JavaScript, TypeScript, JSON, YAML et Markdown ;
- TypeScript pour la vérification des types et des références du monorepo.

ESLint, `typescript-eslint` et Prettier ne font pas partie de la chaîne de
qualité du projet.

## 2. Commandes racine

| Commande            | Fonction                                        |
| ------------------- | ----------------------------------------------- |
| `pnpm lint`         | Analyse statique avec `oxlint`                  |
| `pnpm lint:fix`     | Corrige les problèmes lint auto-corrigeables    |
| `pnpm format`       | Formate les fichiers avec `oxfmt`               |
| `pnpm format:check` | Vérifie le formatage sans modifier les fichiers |
| `pnpm style`        | Vérifie les règles textuelles strictes          |
| `pnpm typecheck`    | Vérifie les types de tous les packages          |
| `pnpm quality`      | Exécute style, lint, format:check et typecheck  |

Les commandes doivent retourner un code non nul dès qu'une vérification
obligatoire échoue. Les fichiers générés (`dist`, `coverage`, caches
TypeScript) sont exclus des vérifications.

## 3. Règles de formatage obligatoires

- Les chaînes utilisent des guillemets doubles (`"texte"`).
- Les points-virgules sont obligatoires en JavaScript et TypeScript.
- L'indentation utilise deux espaces, jamais des tabulations.
- La largeur maximale est de 100 colonnes.
- Les parenthèses des fonctions fléchées sont toujours conservées.
- Les virgules finales sont obligatoires dans les structures multi-lignes.
- Les fins de ligne utilisent LF et chaque fichier finit par un saut de ligne.
- Il ne peut pas y avoir plus d'une ligne vide successive.
- Les espaces en fin de ligne sont interdits dans le code et les fichiers de
  configuration ; Markdown peut utiliser deux espaces pour un saut de ligne
  explicite.

## 4. Règles de sécurité et de robustesse

La configuration interdit ou signale notamment :

- `any` explicite dans le code TypeScript ;
- promesses non attendues ou non traitées ;
- assertions non nulles injustifiées ;
- `eval` et les évaluations implicites ;
- `Math.random` pour les secrets, par revue et par règle dédiée à ajouter si
  le code concerné apparaît ;
- imports `node:*` dans `shared` et dans le cœur universel du client ;
- imports Node.js directs dans le code qui doit fonctionner dans un navigateur ;
- cycles d'import ;
- `console` dans les packages de production.

Les secrets, clés privées, plaintexts et tokens ne doivent jamais être écrits
dans les journaux. Les erreurs publiques doivent être nettoyées avant d'être
transmises à l'application intégratrice.

Le contrat commun [`Logger`](../../packages/shared/src/logger.ts) impose des
événements structurés et des erreurs nettoyées. Une implémentation peut
rediriger ces événements vers une solution de logs, mais elle ne doit jamais
accepter directement un objet `Error` brut ou une donnée secrète.

## 5. Règles d'architecture

- `@opensya/unchat-shared` ne dépend d'aucun package interne.
- `@opensya/unchat-client` et `@opensya/unchat-server` peuvent dépendre de
  `shared`, mais pas l'un de l'autre.
- Le moteur MLS est importé uniquement par l'adaptateur du client.
- Les ports d'infrastructure sont injectés ; les packages ne choisissent pas
  directement une base de données ou un transport.
- Les exports publics passent par `src/index.ts`.

Les détails sont définis dans
[`dependency-rules.md`](../architecture/dependency-rules.md).

## 6. Exceptions

Une exception doit :

1. être locale à un fichier ou à un package ;
2. être justifiée dans la pull request ;
3. expliquer le risque et la date de suppression prévue ;
4. utiliser une directive `oxlint-disable` la plus ciblée possible ;
5. être accompagnée d'un test si elle concerne la sécurité ou l'architecture.

Les exceptions ne doivent jamais masquer une clé privée, un message en clair,
une promesse non traitée ou un import Node.js interdit dans le noyau universel.
