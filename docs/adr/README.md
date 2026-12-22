# Architecture Decision Records

Les ADR (Architecture Decision Records) conservent les décisions qui ont un
impact durable sur l'architecture, la sécurité, le protocole, les packages ou
la distribution.

## Décisions existantes

| ADR                                                 | Sujet                                                     | Statut                  |
| --------------------------------------------------- | --------------------------------------------------------- | ----------------------- |
| [0001](0001-mls-engine.md)                          | Choix du moteur MLS                                       | Accepté sous conditions |
| [0002](0002-cryptographic-suite.md)                 | Suite cryptographique MLS initiale                        | Accepté sous conditions |
| [0003](0003-package-boundaries.md)                  | Séparation des packages client et serveur                 | Accepté                 |
| [0004](0004-runtime-support.md)                     | Support des runtimes                                      | Accepté                 |
| [0005](0005-package-distribution.md)                | Distribution des packages npm                             | Accepté                 |
| [0006](0006-cryptographic-provider.md)              | Contrat et fournisseurs de primitives cryptographiques    | Accepté sous conditions |
| [0007](0007-key-material-protection.md)             | Protection du matériel cryptographique                    | Accepté sous conditions |
| [0008](0008-transactional-state-persistence.md)     | Persistance transactionnelle des états cryptographiques   | Accepté sous conditions |
| [0009](0009-device-identities.md)                   | Identités cryptographiques par appareil                   | Accepté sous conditions |
| [0010](0010-key-package-lifecycle.md)               | Cycle de vie local des KeyPackages                        | Accepté sous conditions |
| [0011](0011-device-authorization-and-revocation.md) | Autorisation et révocation cryptographiques des appareils | Accepté sous conditions |
| [0012](0012-mls-engine-integration.md)              | Intégration du moteur MLS derrière un contrat neutre      | Accepté sous conditions |

Une décision acceptée sous conditions reste soumise à ses critères de
validation. Elle ne doit pas être présentée comme une garantie de production
avant que ces critères soient vérifiés.

L'ADR-0006 définit le contrat portable des primitives cryptographiques et le
premier adaptateur Web Crypto.

## Créer ou modifier une ADR

Créer un nouveau fichier numéroté dans ce répertoire à partir du
[modèle ADR](template.md). Une ADR doit être proposée dans une pull request et
référencer l'issue concernée.

Une ADR acceptée n'est pas réécrite pour effacer l'historique. Lorsqu'une
décision évolue, créer une nouvelle ADR qui référence la précédente et mettre à
jour le statut de l'ancienne avec un lien vers la remplaçante.

Les changements cryptographiques, de protocole, de persistance d'état ou de
garanties de sécurité nécessitent une revue humaine qualifiée avant production.
