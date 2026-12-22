# Documentation Unchat

Cet index est le point d'entrée documentaire du projet. Les documents
spécialisés sont la source de vérité de leur domaine ; cet index les relie
sans recopier leur contenu.

## Démarrage

- [Guide de démarrage](development/getting-started.md)
- [Conventions de développement](development/conventions.md)
- [Politique de contribution](../CONTRIBUTING.md)
- [Instructions pour les agents IA](../AGENTS.md)

## Spécification

- [Spécification du projet](specifications/project-specification.md)

## Architecture

- [Vue d'ensemble](architecture/overview.md)
- [Architecture cryptographique](architecture/cryptographic-architecture.md)
- [Intégration du prototype MLS v0](architecture/mls-v0-integration.md)
- [Contrat public de l'adaptateur MLS](architecture/mls-adapter-contract.md)
- [Politique des primitives cryptographiques](security/cryptographic-primitives.md)
- [Frontières entre les packages](architecture/package-boundaries.md)
- [Règles de dépendances](architecture/dependency-rules.md)
- [Flux protocolaires](architecture/protocol-flows.md)
- [Cycle de vie des clés et états MLS](architecture/key-lifecycle.md)
- [Ports d'aléa et de protection du matériel secret](architecture/secure-material.md)
- [Persistance transactionnelle des états cryptographiques](architecture/transactional-persistence.md)
- [Identités cryptographiques par appareil](architecture/device-identities.md)
- [Cycle de vie sécurisé des KeyPackages](architecture/key-packages.md)
- [Autorisation et révocation des appareils](architecture/device-authorization.md)
- [Distribution des packages](architecture/distribution.md)

## Sécurité

- [Garanties de sécurité](security/security-guarantees.md)
- [Politique de gestion du matériel de clé](security/key-material-policy.md)
- [Modèle de menace](security/threat-model.md)
- [Frontières de confiance](security/trust-boundaries.md)
- [Politique d'évaluation des dépendances](security/dependency-policy.md)
- [Politique de signalement](../SECURITY.md)

## Compatibilité et qualité

- [Matrice de compatibilité des runtimes](compatibility/runtime-matrix.md)
- [Conventions de qualité du code](quality/code-conventions.md)
- [Stratégie de tests](testing/testing-strategy.md)
- [Intégration continue](ci/continuous-integration.md)

## Recherche et décisions

- [Étude des implémentations MLS](research/mls-implementations.md)
- [Index des ADR](adr/README.md)
- [Références normatives](specifications/project-specification.md#références-normatives)

## Références normatives

Les références suivantes encadrent les décisions du projet. Elles ne signifient
pas que toutes les fonctionnalités correspondantes sont déjà implémentées.

| Référence                                                       | Sujet                        |
| --------------------------------------------------------------- | ---------------------------- |
| [RFC 9420](https://www.rfc-editor.org/rfc/rfc9420.html)         | Messaging Layer Security     |
| [RFC 9750](https://www.rfc-editor.org/rfc/rfc9750.html)         | Architecture de sécurité MLS |
| [RFC 9180](https://www.rfc-editor.org/rfc/rfc9180.html)         | HPKE                         |
| [RFC 5869](https://www.rfc-editor.org/rfc/rfc5869.html)         | HKDF                         |
| [RFC 7748](https://www.rfc-editor.org/rfc/rfc7748.html)         | X25519 et X448               |
| [RFC 8032](https://www.rfc-editor.org/rfc/rfc8032.html)         | EdDSA et Ed25519             |
| [RFC 9106](https://www.rfc-editor.org/rfc/rfc9106.html)         | Argon2                       |
| [FIPS 197](https://csrc.nist.gov/pubs/fips/197/final)           | AES                          |
| [NIST SP 800-38D](https://csrc.nist.gov/pubs/sp/800/38/d/final) | GCM                          |
| [Web Crypto API](https://www.w3.org/TR/WebCryptoAPI/)           | Cryptographie du navigateur  |
