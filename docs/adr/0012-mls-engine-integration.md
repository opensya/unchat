# ADR-0012 — Intégration du moteur MLS derrière un contrat neutre

- **Statut :** Accepté sous conditions
- **Date :** 2026-12-22
- **Issue :** [SPEC-013](https://github.com/opensya/unchat/issues/23)
- **Complète :** [ADR-0001 — Choix du moteur MLS](./0001-mls-engine.md)

## Contexte

Le prototype de la branche `v0` démontre les flux MLS essentiels avec
`ts-mls`, mais son organisation ne correspond pas aux frontières du monorepo.
Il faut intégrer ce comportement sans recopier le prototype aveuglément, sans
faire dépendre le serveur du moteur et sans transformer les types internes de
`ts-mls` en contrats applicatifs.

L'intégration doit aussi conserver les invariants de `v0` : cohérence des
KeyPackages, progression des epochs, persistance avant exposition du résultat,
gestion d'un Commit en attente et effacement best-effort du matériel secret.

## Décision

Le prototype est intégré selon les frontières suivantes :

- `@unchatjs/shared` contient les contrats neutres : état de snapshot,
  `SecretMaterialPort`, identité, KeyPackage et erreurs stables ;
- `@unchatjs/client` contient `MlsEnginePort`, `MlsRoom`, le service local des
  KeyPackages et les adaptateurs cryptographiques ;
- `TsMlsEnginePort` et `TsMlsKeyPackageProvider` sont les seules implémentations
  `ts-mls` de cette intégration ;
- `@unchatjs/server` ne dépend pas de `ts-mls`, ne possède aucune clé privée et
  ne contient aucune logique de déchiffrement ;
- l'état MLS est transporté par `EngineGroupState.engineState`, opaque pour les
  couches métier et persisté seulement à travers `TransactionalSnapshotStore` ;
- `MlsRoom` est l'orchestrateur public : elle applique les politiques de room,
  sérialise les transitions et normalise les erreurs ;
- le Commit local produit `onAccept` et `onReject`, et aucun nouvel usage de la
  room n'est autorisé tant que l'un des deux états n'a pas été adopté ;
- `dispose()` efface les deux états candidats détenus en mémoire via
  `SecretMaterialPort`, sans supprimer le snapshot persistant.

La suite utilisée par l'adaptateur est celle décidée par l'ADR-0002 :
`MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519`. Une autre suite peut être
utilisée dans un test isolé uniquement si elle ne devient pas une configuration
de production.

## Alternatives écartées

- **Copier les modules de `v0` dans le serveur :** cela franchirait la frontière
  de confiance et exposerait des secrets au mauvais package.
- **Exposer directement `ts-mls` à l'application :** cela lierait l'application
  à un moteur et rendrait une migration vers `mls-rs` ou OpenMLS coûteuse.
- **Placer les types MLS dans `@unchatjs/shared` :** le package partagé ne doit
  pas dépendre d'un moteur concret ni de ses formats internes.
- **Supprimer le snapshot pendant `dispose()`:** la fermeture d'une instance
  ne doit pas être confondue avec la destruction des données persistées.
- **Attendre le garbage collector pour les secrets :** son calendrier n'est
  pas contrôlable et ne fournit aucune garantie d'effacement.

## Conséquences

- le prototype est utilisable depuis le monorepo sans exposer l'API de
  `ts-mls` comme contrat applicatif ;
- un second moteur pourra implémenter `MlsEnginePort` et réutiliser `MlsRoom` ;
- les formats encodés restent spécifiques à l'adaptateur et ne doivent pas être
  persistés comme contrats publics sans versionnement ;
- l'effacement JavaScript reste best-effort et ne couvre pas les copies internes
  du moteur ou du runtime ;
- la conformité RFC complète, l'interopérabilité et la coordination serveur
  restent hors périmètre de SPEC-013 et sont suivies par M04.

## Conditions de validation

- [x] les modules MLS sont séparés entre `shared`, `client` et `server` ;
- [x] le moteur `ts-mls` est encapsulé derrière `MlsEnginePort` ;
- [x] la suite MLS autorisée est imposée par l'adaptateur ;
- [x] les snapshots passent par le port transactionnel ;
- [x] les commits en attente possèdent des états `onAccept` et `onReject` ;
- [x] les POC de création, jonction, message, restauration et commit en attente
      disposent de tests d'intégration ;
- [x] les états secrets temporaires sont effacés dans `dispose()` ;
- [ ] compléter les vecteurs RFC et l'interopérabilité, suivis par SPEC-020 ;
- [ ] exécuter les tests avec un second moteur MLS ;
- [ ] effectuer la revue de sécurité humaine qualifiée avant production.
