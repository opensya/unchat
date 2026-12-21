# Expérimentations MLS

Ce dossier contient les preuves de concept liées au choix du moteur MLS pour `@opensya/unchat-client`.

## Contrat d'adaptateur

Le prototype commun est défini dans [`src/mls-engine-adapter.ts`](./src/mls-engine-adapter.ts).

La classe abstraite `MlsEngineAdapter` impose une frontière indépendante du moteur pour :

- les métadonnées et capacités du moteur ;
- l'injection de l'`AuthenticationService`, du `KeyStore` et du `StateStore` ;
- l'injection de l'`IdentityStore` pour les identités et clés privées locales ;
- les identités et Credentials ;
- les KeyPackages ;
- la création et la jonction de groupes ;
- l'ajout, la révocation et le renouvellement des membres ;
- le chiffrement et le déchiffrement ;
- le traitement des messages MLS ;
- la sérialisation et la restauration d'un état ;
- la fermeture explicite du moteur.

Cette classe est un contrat de prototype. Elle ne constitue pas encore l'API publique définitive de `@opensya/unchat-client` et ne doit pas être utilisée comme implémentation cryptographique.

## Objectif

Valider que `ts-mls` peut fournir le socle MLS nécessaire au projet dans les environnements prioritaires, sans confondre la preuve de concept avec une implémentation de production.

## Suite principale

Les expérimentations de référence doivent utiliser :

```text
MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
```

La suite suivante est réservée aux essais post-quantiques et ne doit pas être utilisée pour les tests d'interopérabilité principaux :

```text
MLS_256_XWING_AES256GCM_SHA512_Ed25519
```

## Scénarios obligatoires

| Identifiant | Scénario                                              | État       |
| ----------- | ----------------------------------------------------- | ---------- |
| POC-001     | Génération de deux identités et KeyPackages           | À exécuter |
| POC-002     | Création d'un groupe MLS                              | À exécuter |
| POC-003     | Ajout d'un membre hors ligne                          | À exécuter |
| POC-004     | Traitement d'un Welcome                               | À exécuter |
| POC-005     | Chiffrement et déchiffrement d'un message             | À exécuter |
| POC-006     | Rotation des secrets                                  | À exécuter |
| POC-007     | Suppression avec UpdatePath                           | À exécuter |
| POC-008     | Messages reçus dans le désordre                       | À exécuter |
| POC-009     | Rattrapage de plusieurs epochs                        | À exécuter |
| POC-010     | Sérialisation et restauration contrôlée               | À exécuter |
| POC-011     | Exécution Node.js                                     | À exécuter |
| POC-012     | Exécution navigateur                                  | À exécuter |
| POC-013     | Interopérabilité avec une implémentation indépendante | À exécuter |
| POC-014     | Interruption avant et après persistance               | À exécuter |

## Résultat préliminaire

Un prototype externe a déjà validé le chemin nominal avec `ts-mls` : création de groupe, ajout, Welcome, message chiffré et sérialisation.

Ce prototype utilisait une suite X-Wing. Il ne constitue donc pas encore la validation du moteur pour la suite standard du projet.

## Règles de l'expérimentation

- Ne jamais utiliser `unsafeTestingAuthenticationService` comme mécanisme de production.
- Ne jamais publier de clé privée, secret MLS ou données en clair dans les journaux.
- Effacer les valeurs retournées dans `consumed` dès qu'elles ne sont plus nécessaires.
- Conserver les états résultants après chaque opération qui fait évoluer le groupe.
- Tester la restauration après interruption et refuser les états obsolètes.
- Épingler la version de `ts-mls` utilisée dans chaque résultat.
- Enregistrer le runtime, la version Node.js, le navigateur et les dépendances.
- Vérifier les advisories de la version avant chaque nouvelle campagne.

## Format d'un résultat

Chaque expérimentation doit documenter :

```text
Identifiant : POC-xxx
Date : YYYY-MM-DD
Version ts-mls : x.y.z
Suite : ...
Runtime : ...
Résultat : PASS / FAIL / BLOCKED
Observations : ...
Artefacts : ...
```

## Limite du dossier

Les expérimentations ne sont pas l'API publique de `@opensya/unchat-client`. Elles servent à valider le moteur et à identifier les adaptateurs nécessaires : `AuthenticationService`, `KeyStore`, `StateStore` et contrats de livraison.
