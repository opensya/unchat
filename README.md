# Unchat

Unchat est une infrastructure JavaScript de chiffrement de bout en bout basée
sur le protocole Messaging Layer Security (MLS). Le projet sépare les contrats
partagés, le client qui détient l'état cryptographique et les composants
serveur qui ne déchiffrent pas les messages.

> **État actuel : fondations techniques.** Les packages et les contrats de
> base sont initialisés, mais les fonctionnalités MLS complètes, la persistance,
> le transport et les garanties de production ne sont pas encore disponibles.

## Packages

| Package            | Responsabilité actuelle                                    |
| ------------------ | ---------------------------------------------------------- |
| `@unchatjs/shared` | Types, contrats, événements et interfaces neutres partagés |
| `@unchatjs/client` | Point d'intégration du client E2EE et futur adaptateur MLS |
| `@unchatjs/server` | Contrats et composants serveur non déchiffrants            |

Le moteur MLS initial prévu est `ts-mls`, encapsulé derrière un adaptateur. La
suite cryptographique de production prévue est
`MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519`. Cette décision reste soumise
aux validations décrites dans [ADR-0001](docs/adr/0001-mls-engine.md) et
[ADR-0002](docs/adr/0002-cryptographic-suite.md).

## Périmètre

Le projet couvre progressivement :

- l'intégration MLS côté client ;
- la gestion des identités cryptographiques, KeyPackages et états MLS ;
- des ports injectables pour le stockage, le transport et l'authentification ;
- les contrats de livraison utilisables par une application intégratrice ;
- la distribution npm des packages `@unchatjs/*`.

Le serveur ne doit pas détenir de clé privée ni de logique de déchiffrement.
L'application intégratrice reste responsable de l'authentification métier, du
transport concret, du stockage, des permissions et de la protection de son
environnement.

## Installation de développement

Pré-requis : Node.js 20 ou une version ultérieure compatible avec la matrice
du projet, pnpm 12 et Git.

```bash
git clone https://github.com/opensya/unchat.git
cd unchat
pnpm install --frozen-lockfile
pnpm run quality
```

Les commandes utiles sont décrites dans le
[guide de démarrage](docs/development/getting-started.md).

## Limites de sécurité

Unchat ne garantit pas la sécurité d'un appareil autorisé compromis, d'une
application intégratrice mal configurée, d'une dépendance compromise ou de
métadonnées laissées en clair. Le projet ne fournit pas encore d'audit
indépendant, de transparence des clés, de récupération complète ni de garantie
de production. Les garanties et limites détaillées sont dans
[`docs/security/security-guarantees.md`](docs/security/security-guarantees.md)
et [`docs/security/threat-model.md`](docs/security/threat-model.md).

## Documentation

Commencer par l'[index de la documentation](docs/README.md), puis consulter la
[spécification du projet](docs/specifications/project-specification.md), la
[vue d'ensemble de l'architecture](docs/architecture/overview.md) et les
[ADR](docs/adr/README.md).

## Contribution et sécurité

Les contributions suivent [CONTRIBUTING.md](CONTRIBUTING.md). Les vulnérabilités
doivent être signalées selon [SECURITY.md](SECURITY.md), jamais dans une issue
publique.

## Licence

Le projet est distribué sous [Apache License 2.0](LICENSE).
