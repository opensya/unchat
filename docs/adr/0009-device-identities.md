# ADR-0009 — Identités cryptographiques par appareil

- **Statut :** Accepté sous conditions
- **Date :** 2026-12-21
- **Issue :** [SPEC-017](https://github.com/opensya/unchat/issues/27)

## Contexte

Une identité métier peut être utilisée sur plusieurs appareils. MLS doit
toutefois signer avec une identité cryptographique distincte par appareil,
sans accepter une Credential de test, expirée ou incohérente.

## Décision

`@unchatjs/shared` définit les contrats `BusinessIdentity`, `MlsCredential`,
`DeviceIdentity` et `MlsIdentityError`. `@unchatjs/client` fournit
`MlsIdentityStore`, qui génère une paire de signature par appareil, crée une
Credential de production, la vérifie avant usage et conserve la clé privée
derrière une opération de signature.

La validation cryptographique ne remplace pas l'autorisation métier. Une
Credential valide prouve seulement que la clé correspond à la Credential ;
l'intégrateur doit fournir la politique qui autorise l'association métier.

## Alternatives écartées

- Une clé unique pour tous les appareils : elle annule la séparation et rend
  la révocation d'un appareil dangereuse.
- Faire confiance à un identifiant utilisateur : il ne constitue pas une
  Credential cryptographique.
- Exposer la clé privée au consommateur du store : cela multiplie les copies
  et contourne la protection du matériel secret.
- Accepter les Credentials de test en production : cela rendrait les tests
  indiscernables d'une identité utilisable.

## Conséquences

Les moteurs MLS doivent recevoir une Credential vérifiée et signer via le
store. La transparence publique, la révocation distribuée et l'authentification
métier restent des responsabilités futures de l'intégrateur et de
spécifications dédiées.
