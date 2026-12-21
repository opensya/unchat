# ADR-0005 — Distribution des packages npm

- **Statut :** accepté
- **Date :** 2026-12-21
- **Issue :** [SPEC-010](https://github.com/opensya/unchat/issues/10)
- **Décideurs :** Opensya

## Contexte

Unchat est un monorepo TypeScript contenant des contrats communs, un client E2EE
et des composants serveur. Les packages doivent pouvoir être installés dans un
projet externe sans dépendre des liens `workspace:*` ni de fichiers privés du
monorepo.

L'organisation npm `unchatjs` est disponible. La distribution doit préserver la
séparation entre les packages, leurs frontières de sécurité et leur capacité à
évoluer indépendamment.

## Décision

1. Les packages publics sont `@unchatjs/shared`, `@unchatjs/client` et
   `@unchatjs/server`.
2. `@unchatjs/shared` est publiable et ne dépend d'aucun package interne.
3. `tsdown` est utilisé pour produire l'ESM et les déclarations TypeScript dans
   `dist/`.
4. Chaque package définit des exports explicites depuis son point d'entrée.
5. CommonJS n'est pas imposé pour la première version.
6. Changesets gère les versions SemVer et les changelogs par package.
7. Les archives npm sont vérifiées hors monorepo avant toute future publication.
8. La publication npm réelle fera l'objet d'un workflow séparé et explicite.

## Alternatives évaluées

### tsc seul

`tsc` produit correctement du JavaScript et des déclarations, mais ne fournit
pas les garanties de bundling, d'externalisation des dépendances et de contrôle
de sortie attendues pour des bibliothèques npm. `tsdown` est retenu pour la
distribution ; `tsc --noEmit` reste utilisé séparément pour le typecheck.

### Rollup ou esbuild directement

Ces outils offrent un contrôle fin du bundling, mais ajoutent une configuration
et un risque de divergence entre la sortie JavaScript et les déclarations. Ils
seront réévalués si une optimisation de bundle, une compatibilité navigateur ou
un chargement WASM l'exige.

### CommonJS obligatoire

Écarté pour la première distribution : il imposerait une seconde surface
d'exécution et des tests supplémentaires sans besoin identifié. L'ESM est la
surface officielle des packages.

### Changelog manuel global

Écarté : un changelog unique rendrait difficile l'identification des changements
propres à `shared`, `client` ou `server`. Changesets produit un historique par
package et met à jour les dépendances internes selon les versions publiées.

## Conséquences

### Positives

- Les trois packages sont installables indépendamment du monorepo.
- Les frontières de dépendances restent visibles dans les manifestes.
- Les archives peuvent être inspectées et testées avant publication.
- Les versions et changelogs sont cohérents entre packages dépendants.

### Négatives

- Il faut maintenir trois manifestes et potentiellement trois changelogs.
- Les changements publics doivent être accompagnés d'un changeset.
- Une future compatibilité CommonJS nécessitera une décision et une chaîne de
  build dédiée.
- La version du protocole et la migration des états devront être stabilisées
  séparément de SemVer.
