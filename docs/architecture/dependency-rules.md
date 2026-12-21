# Règles de dépendances

**Statut :** proposé  
**Issue :** [SPEC-005](https://github.com/opensya/unchat/issues/5)
**Dernière mise à jour :** 2026-12-20

## 1. Objectif

Ce document définit les règles qui empêchent les dépendances techniques ou
fonctionnelles de franchir les frontières de sécurité du monorepo.

Les règles s'appliquent aux trois packages :

- `@opensya/unchat-client` ;
- `@opensya/unchat-server` ;
- `@opensya/unchat-shared`.

## 2. Graphe de dépendances autorisé

```mermaid
flowchart TB
    client["@opensya/unchat-client"] --> shared["@opensya/unchat-shared"]
    server["@opensya/unchat-server"] --> shared
    client --> clientPorts["Ports et adaptateurs injectés"]
    server --> serverPorts["Ports et adaptateurs injectés"]
    application["Application intégratrice"] --> client
    application --> server
    application --> clientPorts
    application --> serverPorts
```

La relation client/serveur est une relation de protocole et de transport. Elle
ne doit pas devenir une dépendance directe dans les `package.json` ou les
imports TypeScript.

## 3. Règles obligatoires

### R1 — `shared` reste indépendant

`@opensya/unchat-shared` ne peut dépendre d'aucun package interne et ne peut
importer aucun moteur MLS.

Il peut contenir uniquement :

- types et interfaces ;
- identifiants opaques ;
- enveloppes de transport ;
- codes d'erreur et statuts ;
- fonctions de validation sans secret ni effet d'infrastructure.

### R2 — Le client ne dépend pas du serveur

`@opensya/unchat-client` peut dépendre de `@opensya/unchat-shared`, mais jamais
de `@opensya/unchat-server`.

Le client reçoit les services réseau, de stockage, d'authentification et de
transparence par injection de dépendances ou par ports.

### R3 — Le serveur ne dépend pas du client

`@opensya/unchat-server` peut dépendre de `@opensya/unchat-shared`, mais jamais
de `@opensya/unchat-client`.

Le serveur ne doit pas importer le moteur MLS, l'adaptateur MLS ou un module
qui détient une clé privée.

### R4 — Le moteur MLS reste derrière un adaptateur

Le moteur choisi, actuellement `ts-mls`, est une dépendance interne du client.
Les modules publics ne doivent pas exposer directement ses types ou ses
objets mutables.

Toute implémentation alternative, par exemple `mls-rs`, doit respecter le même
contrat d'adaptateur.

### R5 — Les adaptateurs d'infrastructure sont injectés

Les packages ne choisissent pas directement :

- une base de données ;
- un framework HTTP ou WebSocket ;
- un système de fichiers ;
- un fournisseur d'identité ;
- un service cloud ;
- un mécanisme de stockage de clés.

Ces dépendances appartiennent à l'application intégratrice ou à un package
d'adaptation dédié.

### R6 — Les exports publics sont explicites

Un package ne publie que les symboles exportés par son `src/index.ts`. Les
imports vers des chemins internes d'un autre package sont interdits.

Exemple autorisé :

```ts
import type { PackageBoundary } from "@opensya/unchat-shared";
```

Exemple interdit :

```ts
import { internalStore } from "@opensya/unchat-server/src/storage/internal.js";
```

### R7 — Les dépendances de production sont justifiées

Toute nouvelle dépendance de production doit préciser :

1. le package qui la consomme ;
2. la fonctionnalité qui la justifie ;
3. son impact sur la surface de sécurité ;
4. son impact sur la compatibilité Node.js et navigateur ;
5. sa stratégie de maintenance et de remplacement.

Les outils de test, de formatage et de documentation restent des dépendances
de développement.

### R8 — Aucune dépendance circulaire

Le graphe des packages doit rester acyclique. Les contrats communs sont
déplacés dans `shared` plutôt que de créer une dépendance circulaire entre le
client et le serveur.

## 4. Matrice des dépendances

| Package                  | Peut importer                                | Ne doit pas importer                                           |
| ------------------------ | -------------------------------------------- | -------------------------------------------------------------- |
| `@opensya/unchat-shared` | API standard du langage                      | client, serveur, moteur MLS, framework, base de données        |
| `@opensya/unchat-client` | shared, adaptateur MLS interne, ports        | serveur, implémentation de transport, base de données concrète |
| `@opensya/unchat-server` | shared, ports de livraison et de persistance | client, moteur MLS, clés privées, logique de déchiffrement     |
| Application intégratrice | client, serveur, adaptateurs                 | modules internes non exportés                                  |

## 5. Contrôles automatisés

Les contrôles suivants doivent être exécutés en CI :

- vérifier que `shared` n'a aucune dépendance interne ;
- vérifier que client et serveur dépendent uniquement de `shared` parmi les
  packages internes ;
- rechercher les imports directs de `ts-mls` hors de l'adaptateur client ;
- rechercher les imports de chemins internes d'un autre package ;
- détecter les cycles dans le graphe d'import ;
- vérifier que le package serveur ne contient aucune API de déchiffrement.

Une règle de dépendance violée doit faire échouer la CI. Une exception doit
être documentée dans un ADR avant d'être acceptée.

## 6. Procédure d'exception

Une exception temporaire doit :

- être limitée à un package et à un module précis ;
- indiquer la raison technique et le risque ;
- définir une date ou une issue de suppression ;
- être approuvée dans une pull request ;
- être accompagnée d'un test qui empêche l'élargissement de l'exception.

Les exceptions ne peuvent jamais autoriser le transfert d'une clé privée ou
de données en clair vers le serveur.
