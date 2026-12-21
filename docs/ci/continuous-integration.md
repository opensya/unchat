# Intégration continue

**Statut :** proposé  
**Issue :** [SPEC-009](https://github.com/opensya/unchat/issues/9)  
**Dernière mise à jour :** 2026-12-21

## 1. Objectif

Le workflow [`.github/workflows/ci.yml`](../../.github/workflows/ci.yml)
valide les modifications avant leur intégration dans le dépôt. Il vérifie la
qualité du code, le typage, les tests, la compilation et les distributions des
trois paquets du monorepo.

La CI ne publie aucun paquet et n'effectue aucun déploiement.

## 2. Déclenchement

La CI est exécutée dans les cas suivants :

- ouverture, modification ou réouverture d'une pull request ;
- push sur `main` ;
- push sur `develop` si cette branche est utilisée ;
- lancement manuel depuis GitHub Actions.

Les pull requests utilisent l'événement `pull_request`. Le workflow n'utilise
pas `pull_request_target` et n'exécute donc pas du code de pull request avec
les privilèges du dépôt cible.

## 3. Jobs et matrice runtime

### Validation Node.js

Le job `validate` s'exécute sur Node.js 20, 22 et 24, conformément à la
matrice de compatibilité définie dans
[`runtime-matrix.md`](../compatibility/runtime-matrix.md).

Chaque version exécute :

1. l'installation reproductible avec `pnpm install --frozen-lockfile` ;
2. `pnpm run quality` : style, lint, formatage, tests et typage ;

Le build de distribution avec tsdown, la vérification des fichiers `dist/` et
le test d'installation hors monorepo sont exécutés sur Node.js 22. Le choix de
Node.js 22 pour ce job vient de la version de tsdown retenue, tandis que les
packages produits ciblent Node.js 20 et restent validés par le typecheck sur la
matrice complète.

### Navigateur

Le job `browser` utilise Node.js 22 et Chromium via Playwright. Il installe
le navigateur dans l'environnement CI puis exécute `pnpm run test:browser`.

Ce job valide la cible navigateur sans mélanger ses prérequis avec les tests
Node.js.

## 4. Cache et annulation

`actions/setup-node` utilise le cache pnpm, indexé par `pnpm-lock.yaml`.
Toutes les exécutions d'une même branche ou pull request appartiennent au
même groupe de concurrence. Une exécution obsolète est annulée lorsqu'une
nouvelle exécution démarre.

## 5. Permissions et sécurité

Les permissions globales sont limitées à `contents: read`. Aucun secret n'est
requis par la CI et aucun secret ne doit être ajouté à ce workflow.

Les actions externes sont épinglées sur des SHA immuables :

| Action               | Version documentée | SHA                                        |
| -------------------- | ------------------ | ------------------------------------------ |
| `actions/checkout`   | `v4.2.2`           | `11bd71901bbe5b1630ceea73d27597364c9af683` |
| `pnpm/action-setup`  | `v4.0.0`           | `fe02b34f77f8bc703788d5817da081398fad5dd2` |
| `actions/setup-node` | `v4.4.0`           | `49933ea5288caeca8642d1e84afbd3f7d6820020` |

Le checkout désactive la persistance des identifiants GitHub. Le workflow ne
contient aucune étape de publication npm, de déploiement ou d'écriture dans le
dépôt.

Les tests provenant d'une pull request doivent rester exécutés avec des
permissions de lecture. Il est interdit d'ajouter une étape privilégiée qui
évaluerait du code non fiable ou exposerait des secrets à une pull request.

## 6. Protections de branches recommandées

La branche `main` doit être protégée avec les règles suivantes :

- interdiction des pushs directs ;
- pull request obligatoire pour toute modification ;
- au moins une approbation indépendante ;
- résolution obligatoire des conversations de revue ;
- branche à jour avec `main` avant fusion ;
- vérifications obligatoires :
  - `Validate (Node.js 20.x)` ;
  - `Validate (Node.js 22.x)` ;
  - `Validate (Node.js 24.x)` ;
  - `Validate browser (Chromium)` ;
- interdiction du contournement des vérifications par les administrateurs ;
- interdiction de la suppression et du force-push sur `main`.

Ces règles doivent être configurées dans les règles de branche ou les rulesets
GitHub du dépôt. Elles ne sont pas configurables de façon fiable par le fichier
workflow seul.

## 7. Politique d'échec et de publication

Chaque commande de validation est bloquante : une sortie non nulle arrête le
job et fait échouer la CI. La fusion doit être interdite tant que toutes les
vérifications obligatoires n'ont pas réussi.

SPEC-009 ne contient aucune publication npm. Une future publication devra faire
l'objet d'un workflow séparé, avec une approbation explicite, des permissions
dédiées et des secrets isolés.

## 8. Limites

- La CI valide les runtimes Node.js et Chromium prévus par l'infrastructure
  actuelle ; Firefox, Safari, Workers, Deno et Bun restent à couvrir dans des
  jobs dédiés.
- La CI ne réalise pas d'audit cryptographique.
- La protection effective de `main` dépend de la configuration GitHub du dépôt
  et doit être vérifiée après intégration du workflow.
- La disponibilité des versions Node.js et des navigateurs dépend des runners
  GitHub Actions.
