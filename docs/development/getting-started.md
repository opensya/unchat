# Guide de démarrage

Ce guide prépare un environnement de développement reproductible pour le
monorepo Unchat. Il ne prétend pas fournir une conversation MLS complète : les
fonctionnalités non présentes dans le code restent hors disponibilité.

## 1. Pré-requis

- Git ;
- Node.js 20 ou une version ultérieure couverte par la matrice du projet ;
- pnpm 12 ;
- Chromium uniquement pour les tests navigateur.

Vérifier les versions :

```bash
node --version
pnpm --version
git --version
```

## 2. Récupérer le dépôt

```bash
git clone https://github.com/opensya/unchat.git
cd unchat
pnpm install --frozen-lockfile
```

Le fichier `pnpm-lock.yaml` doit rester versionné. Ne pas remplacer une
installation reproductible par une mise à jour globale de la lockfile sans
raison documentée.

## 3. Vérifier l'environnement

```bash
pnpm run quality
pnpm run typecheck
pnpm run build
```

La commande `quality` couvre le style, `oxlint`, le formatage et le typage. Les
tests ciblés peuvent être lancés avec `pnpm test:unit`,
`pnpm test:integration`, `pnpm test:security` ou une autre commande de la
[stratégie de tests](../testing/testing-strategy.md).

Pour vérifier les archives de packages comme un consommateur externe :

```bash
pnpm run package:verify
```

## 4. Tests navigateur

Installer Chromium une seule fois dans l'environnement local :

```bash
pnpm exec playwright install chromium
pnpm run test:browser
```

Les tests navigateur sont séparés de la suite Node.js et ne remplacent pas les
tests de compatibilité de la CI.

## 5. Comprendre le monorepo

- `packages/shared` contient les contrats neutres ;
- `packages/client` contient le futur cœur côté appareil ;
- `packages/server` contient les composants non déchiffrants ;
- `docs/` contient les décisions et spécifications ;
- `tests/` contient l'infrastructure et les fixtures de tests ;
- `experiments/` contient les preuves de concept qui ne sont pas des API
  publiques.

Lire ensuite la [vue d'ensemble de l'architecture](../architecture/overview.md),
les [règles de dépendances](../architecture/dependency-rules.md) et les
[ADR](../adr/README.md).

## 6. Première contribution

1. Choisir ou créer une issue suffisamment précise.
2. Créer une branche `feat/`, `fix/`, `docs/`, `security/`, `test/` ou `chore/`.
3. Lire `AGENTS.md`, `CONTRIBUTING.md` et les documents du périmètre.
4. Modifier uniquement les fichiers nécessaires.
5. Exécuter les validations applicables et vérifier le diff.
6. Ouvrir une pull request avec le modèle du dépôt.

Les changements de cryptographie, d'identité, de gestion des clés, de
persistance d'état ou de protocole nécessitent une revue humaine qualifiée.

## 7. Ce qui n'est pas encore disponible

L'environnement initial ne fournit pas encore une implémentation MLS complète,
un transport serveur concret, une persistance sécurisée prête pour la
production, une transparence des clés, une récupération complète ou un audit
indépendant. Ne pas utiliser les exemples expérimentaux comme une API garantie.
