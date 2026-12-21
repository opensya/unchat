# Matrice de compatibilité des runtimes

**Statut :** proposé  
**Issue :** [SPEC-006](https://github.com/opensya/unchat/issues/6)
**Dernière mise à jour :** 2026-12-21

## 1. Objectif

Cette matrice définit les environnements d'exécution visés par Unchat et les
conditions nécessaires pour déclarer un runtime compatible.

Elle concerne principalement `@opensya/unchat-client`. Le package
`@opensya/unchat-server` vise d'abord les runtimes serveur JavaScript, tandis
que `@opensya/unchat-shared` doit rester indépendant d'un environnement
particulier.

Un runtime marqué `à valider` est une cible de conception, mais n'a pas encore
été confirmé par un POC reproductible couvrant tous les scénarios MLS et la
restauration de l'état.

## 2. Légende

| Statut         | Signification                                                  |
| -------------- | -------------------------------------------------------------- |
| Supporté       | Vérifié par la CI ou un POC reproductible                      |
| À valider      | Cible prévue, couverture de test incomplète                    |
| Expérimental   | Utilisable pour une expérimentation sans engagement de support |
| Hors périmètre | Non pris en charge pour la version actuelle                    |

## 3. Matrice principale

| Runtime                       | `shared` | `client`               | `server`        | Statut initial        | Validation requise                          |
| ----------------------------- | -------- | ---------------------- | --------------- | --------------------- | ------------------------------------------- |
| Node.js 20 LTS                | Oui      | Oui                    | Oui             | À valider             | POC Node, tests MLS et restauration         |
| Node.js 22 LTS                | Oui      | Oui                    | Oui             | Supporté pour les POC | Compléter POC-011                           |
| Node.js 24 LTS                | Oui      | Oui                    | Oui             | À valider             | CI dédiée et vérification des dépendances   |
| Navigateurs Chromium modernes | Oui      | Oui                    | Non prioritaire | À valider             | POC navigateur et Web Crypto                |
| Firefox moderne               | Oui      | Oui                    | Non prioritaire | À valider             | POC navigateur et Web Crypto                |
| Safari 17+                    | Oui      | Oui                    | Non prioritaire | À valider             | POC navigateur et stockage                  |
| Web Worker                    | Oui      | Oui                    | Non applicable  | À valider             | Test sans DOM ni API Node.js                |
| Deno                          | Oui      | Expérimental           | Expérimental    | Expérimental          | Exports ESM et APIs globales                |
| Bun                           | Oui      | Expérimental           | Expérimental    | Expérimental          | Compatibilité Node et dépendances MLS       |
| React Native                  | Oui      | Hors périmètre initial | Hors périmètre  | Hors périmètre        | Décision séparée sur les primitives natives |
| Cloudflare Workers            | Oui      | Expérimental           | Expérimental    | Expérimental          | Web Crypto, bundle et absence d'API Node    |

Les versions « modernes » de navigateur sont les versions maintenues par leur
fournisseur au moment de la validation CI. Cela ne garantit pas le support des
anciens navigateurs.

## 4. Pré-requis communs

Un runtime candidat doit fournir ou permettre d'injecter :

- une source d'aléa cryptographiquement sûre ;
- les primitives requises par la suite
  `MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519` ;
- `Uint8Array`, `ArrayBuffer` et les opérations binaires nécessaires ;
- `TextEncoder` et `TextDecoder` si utilisés par l'API publique ;
- une horloge fiable pour les durées de vie des KeyPackages ;
- un mécanisme de persistance fourni par l'application ;
- un transport fourni par l'application.

Le client ne doit pas supposer la présence de `window`, `document`,
`localStorage`, `process`, `Buffer` ou des modules `node:*` dans son cœur.

## 5. Règles par package

### 5.1 `@opensya/unchat-shared`

Le package shared doit être compatible avec tout runtime ESM et TypeScript. Il
ne doit utiliser aucune API spécifique à Node.js ou au navigateur.

### 5.2 `@opensya/unchat-client`

Le client est conçu pour Node.js, les navigateurs modernes et les Web Workers.
Le stockage de l'identité, des clés et de l'état MLS, ainsi que le transport,
sont fournis par des ports injectés.

### 5.3 `@opensya/unchat-server`

Le serveur est d'abord validé sur Node.js. Il peut utiliser les APIs serveur
via des adaptateurs, mais ne doit pas importer le client ni le moteur MLS.

## 6. Compatibilité du moteur MLS

Le moteur initial est `ts-mls`, utilisé derrière `MlsEngineAdapter`.

La compatibilité du client avec un runtime nécessite la vérification de :

1. création et validation des identités ;
2. génération et signature des KeyPackages ;
3. création et jonction d'un groupe ;
4. ajout, retrait et mise à jour des membres ;
5. chiffrement et déchiffrement des messages ;
6. messages hors ordre et rattrapage ;
7. sérialisation et restauration de l'état ;
8. nettoyage des buffers et gestion des erreurs ;
9. absence d'API spécifique à un autre runtime.

Le choix de la suite standard reste obligatoire pour la compatibilité
interopérable : `MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519`. Les suites
privées ou expérimentales, dont X-Wing, ne peuvent pas faire passer un runtime
au statut supporté.

## 7. Plan de validation

| POC       | Runtime ou propriété | Résultat attendu                                  |
| --------- | -------------------- | ------------------------------------------------- |
| POC-011   | Node.js              | Client et serveur exécutés avec la suite standard |
| POC-012   | Navigateur           | Client exécuté sans import Node.js dans le cœur   |
| POC-013   | Interopérabilité     | Messages et commits conformes au format MLS       |
| POC-014   | Interruption         | Restauration après interruption et redémarrage    |
| CI shared | ESM générique        | Aucun import d'API spécifique au runtime          |
| CI client | Node.js + navigateur | Scénarios MLS critiques sur les deux cibles       |
| CI server | Node.js              | Aucune dépendance vers le client ou le moteur MLS |

Un POC doit enregistrer la version exacte du runtime, le système, le moteur de
test, les options de build et le résultat. Les résultats sont ajoutés à
`experiments/mls/` ou à la documentation de compatibilité.

## 8. Politique de support

- Une version LTS de Node.js est supportée pendant sa maintenance active, sous
  réserve des tests CI.
- Les navigateurs sont supportés lorsqu'ils sont maintenus par leur fournisseur
  et passent la suite de tests du client.
- Les anciennes versions peuvent fonctionner sans être supportées.
- Toute rupture de runtime doit être documentée et couverte par un test de
  non-régression si elle est détectée.
- Toute API spécifique à un runtime doit être isolée dans un adaptateur.

## 9. Limites connues

Cette matrice ne garantit pas la disponibilité d'un stockage sécurisé dans
l'environnement hôte, les performances, la taille maximale des messages, la
sécurité d'une intégration qui persiste mal les clés privées, ni la compatibilité
avec les runtimes sans Web Crypto.
