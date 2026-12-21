# Stratégie de distribution des packages

**Statut :** proposé  
**Issue :** [SPEC-010](https://github.com/opensya/unchat/issues/10)  
**Dernière mise à jour :** 2026-12-21

## 1. Packages publiés

Le monorepo produit trois packages npm indépendants sous l'organisation
`unchatjs` :

| Package            | Rôle                                          | Dépendance interne |
| ------------------ | --------------------------------------------- | ------------------ |
| `@unchatjs/shared` | Contrats et types neutres                     | aucune             |
| `@unchatjs/client` | API E2EE et gestion de l'état MLS côté client | `@unchatjs/shared` |
| `@unchatjs/server` | Services serveur non déchiffrants             | `@unchatjs/shared` |

`@unchatjs/shared` est publiable et public. Il ne doit plus être marqué
`private`, car les deux autres packages en dépendent après installation hors du
monorepo.

## 2. Format de compilation

La compilation de production utilise `tsdown`, avec TypeScript pour la
génération des déclarations, et un répertoire `dist/` par package. Chaque
package publie :

- des modules ESM JavaScript ;
- des déclarations TypeScript `.d.ts` ;
- un manifeste contenant des exports explicites ;
- un `CHANGELOG.md` généré par Changesets.

Les exports publics passent par `src/index.ts`. Les chemins internes ne sont
pas exposés.

```json
{
  "type": "module",
  "types": "./dist/index.d.ts",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "import": "./dist/index.js"
    }
  }
}
```

CommonJS a été évalué mais n'est pas imposé dans la première distribution.
L'API ESM est la surface officielle. Une compatibilité CommonJS éventuelle
devra faire l'objet d'une décision séparée et de tests dédiés.

## 3. Runtimes et dépendances

Les packages déclarent Node.js `>=20` comme runtime minimum pour les usages
Node.js. Le client conserve sa cible navigateur et doit utiliser uniquement les
APIs injectées ou disponibles dans les runtimes documentés par la matrice de
compatibilité.

`@unchatjs/shared` n'a aucune dépendance interne et reste indépendant de Node.js
et du navigateur. `client` et `server` déclarent explicitement leur dépendance
vers la version publiée de `shared`.

Aucun chargement WASM n'est actuellement requis par la distribution. Si un
moteur MLS WASM est ajouté, son chargement devra être isolé dans l'adaptateur
MLS, documenté par runtime et vérifié dans les archives npm.

## 4. Versioning et compatibilité

Les packages suivent SemVer :

- `patch` pour une correction rétrocompatible ;
- `minor` pour une fonctionnalité rétrocompatible ;
- `major` pour une rupture d'API, de comportement contractuel ou de format.

La version npm d'un package ne remplace pas la version du protocole. Les
versions de protocole et de sérialisation MLS doivent être identifiées
séparément dans les métadonnées d'état ou de message lorsqu'elles deviennent
nécessaires.

Un client et un serveur compatibles doivent partager la même version majeure
de protocole. Une incompatibilité doit être détectée explicitement et produire
une erreur stable ; elle ne doit jamais déclencher un repli silencieux vers un
mode moins sûr.

Les états MLS persistés doivent porter un identifiant de format et une version
de migration avant d'être considérés comme une API stable. Une version majeure
qui rend un état incompatible doit fournir un migrateur explicite ou refuser la
restauration avec une erreur documentée. Aucun migrateur automatique n'est
introduit tant que le format de persistance n'est pas stabilisé.

## 5. Changesets et changelogs

Chaque changement du comportement publié d'un package doit ajouter un fichier
`.changeset/*.md`. La configuration est publique afin de préparer la
publication des packages scoped `@unchatjs/*`.

```bash
pnpm changeset
pnpm version:packages
```

`pnpm version:packages` consomme les changesets et met à jour les versions, les
dépendances internes et les `CHANGELOG.md`. La publication npm est volontairement
hors périmètre de SPEC-010.

Les changements qui ne modifient pas les packages publiés — documentation, CI,
tests seuls et outils internes — ne nécessitent pas de changeset.

## 6. Packaging et vérification

Générer les archives :

```bash
pnpm package
```

Les archives sont écrites dans `artifacts/packages/`, qui est ignoré par Git.
Vérifier une installation indépendante du monorepo :

```bash
pnpm package:verify
```

Cette vérification compile les trois packages, génère leurs archives, les
installe dans un répertoire temporaire externe et importe les trois points
d'entrée publics.

## 7. Contenu autorisé des archives

Les archives ne doivent contenir que les fichiers nécessaires à l'utilisation
du package :

- `dist/` ;
- `CHANGELOG.md` ;
- `package.json`.

Les tests, fixtures, sources internes, fichiers de configuration, secrets,
rapports de couverture et fichiers du monorepo sont exclus par le champ
`files` des manifestes et doivent être vérifiés avec `pnpm pack --dry-run`.

## 8. Limites

- La publication réelle sur npm et la gestion des tokens sont hors périmètre.
- Les packages ne promettent pas encore une compatibilité protocolaire stable
  avant la définition de l'API publique MLS.
- La compatibilité CommonJS n'est pas garantie.
- Les runtimes non Node.js doivent être validés selon la matrice avant d'être
  déclarés supportés.
