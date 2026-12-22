# Contrat public de l'adaptateur MLS

**Issue de conception :** [SPEC-021](https://github.com/opensya/unchat/issues/31)
**Intégration initiale :** [SPEC-013](https://github.com/opensya/unchat/issues/23)
**ADR :** [ADR-0012](../adr/0012-mls-engine-integration.md)

## 1. Objectif

Le contrat `MlsEnginePort` fournit une frontière stable entre l'orchestration
du client et un moteur MLS concret. `ts-mls` est le premier adaptateur ; un
adaptateur `mls-rs`, OpenMLS/WASM ou un autre moteur devra conserver ce contrat
sans imposer ses types internes à l'application.

## 2. Opérations

| Opération      | Entrée principale                                   | Résultat neutre                         |
| -------------- | --------------------------------------------------- | --------------------------------------- |
| `createGroup`  | identifiant, type de room et KeyPackage local       | `EngineGroupState` initial              |
| `joinGroup`    | Welcome et KeyPackage local                         | `EngineGroupState` rejoint              |
| `addMembers`   | état opaque et KeyPackages publics                  | Commit, Welcome et deux états candidats |
| `removeMember` | état opaque et index du membre                      | Commit et deux états candidats          |
| `update`       | état opaque                                         | Commit et deux états candidats          |
| `members`      | état opaque                                         | membres neutres et identités encodées   |
| `encrypt`      | état, contenu et données authentifiées optionnelles | message MLS et état suivant             |
| `receive`      | état, message et politique                          | résultat de réception et état suivant   |
| `catchUp`      | état, liste de commits et politique                 | résultats ordonnés et état suivant      |

La persistance et la restauration sont des responsabilités de `MlsRoom` et de
`TransactionalSnapshotStore`. Le moteur ne connaît pas le stockage, le
transport ni la base de données.

## 3. États et invariants

`EngineGroupState` expose les métadonnées nécessaires à l'orchestration et un
`engineState` opaque. L'adaptateur doit garantir que :

- l'identifiant du groupe, l'epoch et le moteur correspondent à l'état ;
- un état retourné est utilisable pour l'opération suivante ou explicitement
  marqué comme retiré ;
- un Commit local ne remplace pas l'état persisté avant la confirmation de la
  transition ;
- `onAccept` et `onReject` ne sont jamais réutilisés simultanément ;
- les buffers devenus inutiles sont remis au `SecretMaterialPort` ;
- aucune erreur publique ne contient de clé, secret, plaintext ou état opaque.

## 4. Erreurs et compatibilité

`MlsRoom` traduit les erreurs d'entrée, de politique, de cycle de vie, de
persistance et de moteur en `RoomError`. Les codes publics actuels sont
`NOT_READY`, `ALREADY_READY`, `COMMIT_PENDING`, `NO_PENDING_COMMIT`,
`INVALID_INPUT`, `POLICY_VIOLATION`, `SNAPSHOT_MISMATCH`, `REMOVED`,
`DISPOSED` et `ENGINE_FAILURE`.

Un snapshot est accepté seulement si son format, son moteur et sa structure
sont compatibles. Le contrat d'adaptateur ne permet pas de restaurer
silencieusement un état produit par un moteur différent.

## 5. Garanties non fournies

L'adaptateur ne garantit pas à lui seul :

- l'effacement physique de toutes les copies en mémoire JavaScript ;
- la disponibilité ou l'ordre de livraison assuré par le serveur ;
- la conformité complète à tous les scénarios RFC 9420 ;
- l'interopérabilité avec un autre moteur sans tests dédiés ;
- la sécurité d'un appareil ou d'une dépendance déjà compromis ;
- la coordination distribuée des epochs entre plusieurs clients.

Ces garanties nécessitent les tests de SPEC-020, les ports d'infrastructure et
une revue de sécurité humaine qualifiée.

## 6. Règle de migration

Pour intégrer un moteur alternatif, l'implémentation doit :

1. implémenter `MlsEnginePort` sans exposer ses propres types ;
2. utiliser la suite autorisée ou documenter une capacité distincte ;
3. traduire ses erreurs vers les codes stables ;
4. respecter les invariants de snapshot et de Commit en attente ;
5. passer les tests de contrat communs avant d'être proposée comme moteur.
