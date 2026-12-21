# ADR-0001 — Choix du moteur MLS

**Statut :** accepté sous conditions  
**Date :** 17 décembre 2026  
**Issue :** [SPEC-002](https://github.com/opensya/unchat/issues/2)

## Contexte

Le projet doit fournir une infrastructure JavaScript de chiffrement de bout en bout basée sur MLS, conformément à la RFC 9420.

Le package client doit fonctionner avec TypeScript, Node.js et les navigateurs modernes. Le projet ne doit pas réimplémenter MLS ni ses primitives cryptographiques lorsque des implémentations existantes sont disponibles.

Les candidats étudiés sont `ts-mls`, OpenMLS, mls-rs, MLS++ et mls-kmp.

## Décision

Le moteur MLS initial de `@opensya/unchat-client` sera `ts-mls`.

La suite cryptographique utilisée par défaut en production sera :

```text
MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
```

La suite `MLS_256_XWING_AES256GCM_SHA512_Ed25519` peut être utilisée uniquement dans des expérimentations isolées. Elle ne constitue pas la suite d'interopérabilité ou de production du projet.

## Raisons

- `ts-mls` est écrit en TypeScript, ce qui réduit la complexité d'intégration ;
- l'API peut être utilisée directement par le package client ;
- Node.js et les navigateurs sont des cibles directes ;
- la suite MLS standard retenue est disponible ;
- le projet peut étendre ou maintenir un fork TypeScript si une fonctionnalité nécessaire manque ;
- les implémentations Rust restent disponibles pour l'interopérabilité et la comparaison ;
- la décision correspond à la capacité de l'équipe à comprendre, tester et maintenir le code.

Le choix est un choix d'ingénierie et de maintenabilité. Il ne constitue pas une certification de sécurité du moteur.

## Conditions de validation

La décision ne pourra être considérée comme prête pour une utilisation de production qu'après validation de tous les points suivants :

- [ ] tests avec la suite MLS standard ;
- [ ] tests de vecteurs RFC 9420 ;
- [ ] création de groupe, ajout, Welcome, Commit et chiffrement ;
- [ ] suppression d'un membre avec vérification de l'UpdatePath ;
- [ ] renouvellement des secrets ;
- [ ] messages reçus hors ordre ;
- [ ] rattrapage de plusieurs epochs ;
- [ ] sérialisation et restauration contrôlée ;
- [ ] interruption pendant une opération ;
- [ ] absence de réutilisation de secrets consommés ;
- [ ] exécution Node.js ;
- [ ] exécution navigateur ;
- [ ] interopérabilité avec OpenMLS ou mls-rs ;
- [ ] analyse des dépendances ;
- [ ] revue de sécurité humaine qualifiée ;
- [ ] vérification de la version corrigeant les advisories connues ;
- [ ] audit indépendant avant une revendication de sécurité de production.

## Architecture d'intégration

`ts-mls` sera encapsulé par le package client. Le moteur ne sera pas exposé directement comme contrat public du projet.

```mermaid
flowchart LR
    application["Application intégratrice"] --> client["@opensya/unchat-client"]
    client --> adapter["Adaptateur ts-mls"]
    adapter --> mls["Moteur MLS"]
    client --> keystore["KeyStore"]
    client --> statestore["StateStore"]
    client --> auth["AuthenticationService"]
    client --> server["Contrats de livraison"]
```

Cette encapsulation doit permettre de remplacer le moteur si une contrainte de sécurité, d'interopérabilité ou de maintenance l'exige.

## Responsabilités qui restent à la charge d'Opensya

Le choix de `ts-mls` ne fournit pas automatiquement :

- l'autorisation des appareils ;
- l'identité métier et la validation des Credentials ;
- la réservation et la consommation serveur des KeyPackages ;
- la coordination des epochs concurrents ;
- la persistance transactionnelle ;
- la protection des clés privées ;
- la transparence des clés ;
- le chiffrement des fichiers et archives ;
- la sauvegarde et la récupération ;
- la politique d'accès à l'historique ;
- le transport ou le serveur HTTP.

## Risques et mesures

| Risque                                | Mesure                                                                                  |
| ------------------------------------- | --------------------------------------------------------------------------------------- |
| Vulnérabilité dans le moteur          | Suivi des advisories, version épinglée, tests de non-régression et audit indépendant    |
| Couverture RFC incomplète             | Vecteurs officiels et interopérabilité OpenMLS/mls-rs                                   |
| Erreur de gestion d'état              | StateStore transactionnel et tests d'interruption                                       |
| Réutilisation de secrets              | Traitement obligatoire des valeurs `consumed` et effacement best-effort                 |
| Credential non authentifié            | AuthenticationService explicite et refus des Credentials de test                        |
| Suite non interopérable               | Suite standard obligatoire en production ; suites privées uniquement en expérimentation |
| Abandon ou changement du projet amont | Encapsulation, suivi de version et possibilité de fork documentée                       |
| Limites de JavaScript                 | Documentation des garanties d'effacement et minimisation de l'exposition mémoire        |

## Alternatives rejetées

### OpenMLS

Alternative techniquement solide et utile pour l'interopérabilité, mais son intégration impose une couche Rust/WASM et une gestion runtime supplémentaire.

### mls-rs

Alternative très complète avec WASM et stockage configurable, mais plus complexe à intégrer et à valider dans notre cible TypeScript. Elle reste un candidat de comparaison prioritaire.

### MLS++

Implémentation C++ utile pour l'interopérabilité, mais trop coûteuse à distribuer directement dans un package JavaScript multi-runtime.

### mls-kmp

Implémentation multiplateforme intéressante, mais l'ajout d'une chaîne Kotlin n'apporte pas d'avantage suffisant pour le package TypeScript initial.

### Réimplémentation interne

Rejetée. Elle augmenterait fortement le risque cryptographique, le coût de maintenance et la difficulté d'interopérabilité.

## Conséquences positives

- intégration TypeScript directe ;
- API publique plus facile à concevoir ;
- possibilité de corriger ou d'étendre le moteur en TypeScript ;
- expérimentation rapide dans les runtimes cibles ;
- séparation claire entre moteur MLS et infrastructure Opensya.

## Conséquences négatives

- le projet assume une responsabilité importante de revue et de tests autour du moteur ;
- l'absence d'audit interdit toute revendication de sécurité absolue ;
- le support navigateur et les performances doivent être mesurés ;
- un fork pourrait devenir nécessaire et créer une charge de maintenance ;
- il faudra surveiller activement les vulnérabilités et changements amont.

## Références

- [RFC 9420](https://www.rfc-editor.org/rfc/rfc9420.html)
- [Dépôt ts-mls](https://github.com/LukaJCB/ts-mls)
- [Politique de sécurité ts-mls](https://github.com/LukaJCB/ts-mls/security)
- [Dépôt OpenMLS](https://github.com/openmls/openmls)
- [Dépôt mls-rs](https://github.com/awslabs/mls-rs)
