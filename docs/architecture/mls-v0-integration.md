# Intégration du prototype MLS v0

**Issue :** [SPEC-013](https://github.com/opensya/unchat/issues/23)
**Milestone :** [M04 — Moteur MLS](https://github.com/opensya/unchat/milestone/4)
**ADR :** [ADR-0012](../adr/0012-mls-engine-integration.md)

## 1. Objectif

Cette documentation décrit la migration du prototype `v0` vers le monorepo.
Elle précise ce qui a été adapté, les frontières respectées et les limites qui
restent ouvertes dans M04. Le prototype sert de référence comportementale ; il
ne constitue pas une API à recopier telle quelle.

## 2. Cartographie des modules

| Prototype v0             | Monorepo intégré                                    | Responsabilité                                       |
| ------------------------ | --------------------------------------------------- | ---------------------------------------------------- |
| `Room2`                  | `MlsRoom`                                           | orchestration d'une room, politiques et cycle de vie |
| état binaire de room     | `TransactionalSnapshotStore`                        | lecture, restauration et remplacement conditionnel   |
| adaptateur `ts-mls`      | `TsMlsEnginePort`                                   | traduction entre le port neutre et `ts-mls`          |
| génération de KeyPackage | `TsMlsKeyPackageProvider`                           | génération et validation des parties publique/privée |
| identité de test         | `MlsIdentityStore` et service d'identité/KeyPackage | identité par appareil et rattachement des packages   |
| erreurs du moteur        | `RoomError`, `KeyPackageError` et erreurs partagées | erreurs stables sans secret                          |
| helpers de nettoyage v0  | `SecretMaterialPort` et `SecretBuffer`              | effacement best-effort des buffers possédés          |

Les types internes de `ts-mls` restent confinés aux fichiers de l'adaptateur.
Les autres packages manipulent uniquement les types neutres de `shared` et de
`client`.

## 3. Fonctionnalités intégrées

L'intégration couvre les flux suivants :

- création d'un groupe et jonction avec un Welcome ;
- ajout et retrait de membres ;
- production et traitement de Commit et de Proposal ;
- chiffrement et réception de messages applicatifs ;
- rattrapage de commits et contrôle des epochs ;
- persistance transactionnelle et restauration d'un snapshot ;
- maintien de deux états candidats pendant la coordination d'un Commit ;
- confirmation ou rejet d'un Commit en attente ;
- contrôle de la cohérence entre KeyPackage public et privé ;
- consommation à usage unique des KeyPackages privés ;
- effacement des états MLS temporaires lors de la fermeture d'une room.

## 4. Différences assumées avec v0

L'implémentation intégrée ne conserve pas l'organisation du prototype lorsque
celle-ci contredit l'architecture du monorepo :

1. `MlsRoom` reçoit ses ports par injection au lieu d'utiliser des helpers
   globaux ;
2. les snapshots passent par `TransactionalSnapshotStore` et sont écrits avant
   l'exposition du résultat ;
3. les KeyPackages privés restent dans le service local et sont remis au moteur
   uniquement dans une portée de consommation ;
4. les erreurs du moteur sont traduites en erreurs stables et nettoyées ;
5. la suite de production est imposée à
   `MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519` ;
6. l'état du moteur est opaque pour l'API applicative ;
7. `dispose()` nettoie les deux états candidats d'un Commit en attente, sans
   supprimer le snapshot persistant.

## 5. Tests portés

Les scénarios de room sont portés dans
[`mls-room.test.ts`](../../packages/client/tests/mls-room.test.ts) :

- création, envoi et restauration ;
- ajout avec Welcome et confirmation ;
- rejet d'un Commit en attente ;
- politique de conversation directe ;
- jonction d'un second membre ;
- nettoyage des états secrets dans `dispose()`.

Les scénarios d'identité et de KeyPackages sont portés dans
[`mls-identity-key-package.test.ts`](../../packages/client/tests/mls-identity-key-package.test.ts),
notamment la validation de Credential, la consommation unique et la jonction
via le service local.

## 6. Limites et suites M04

SPEC-013 n'est pas une certification de conformité MLS. Les éléments suivants
restent à traiter ou à approfondir :

- vecteurs RFC 9420 exhaustifs ;
- messages hors ordre, commits obsolètes et rattrapage multi-epochs complet ;
- test d'interopérabilité avec OpenMLS ou `mls-rs` ;
- validation systématique Node.js et navigateur ;
- tests exécutables par un second adaptateur MLS ;
- coordination serveur des epochs et transport concret ;
- audit de sécurité indépendant.

Ces travaux sont suivis principalement par
[SPEC-020](https://github.com/opensya/unchat/issues/30) et
[SPEC-021](https://github.com/opensya/unchat/issues/31). Les résultats des tests
de conformité ne doivent pas être déduits de la réussite des POC intégrés.
