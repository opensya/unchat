# ADR-0006 — Contrat et fournisseurs de primitives cryptographiques

**Statut :** accepté sous conditions  
**Date :** 2026-12-21  
**Issue :** [SPEC-014](https://github.com/opensya/unchat/issues/24)  
**Remplace :** aucune

## Contexte

Unchat doit utiliser des primitives cryptographiques dans plusieurs runtimes
JavaScript et conserver la possibilité de remplacer un fournisseur sans
modifier l'API applicative. Le prototype `v0` délègue déjà les primitives à
`ts-mls` et utilise des contrôles de cohérence et d'effacement qui doivent être
préservés.

Le projet doit éviter deux erreurs opposées : exposer directement une API
spécifique à Web Crypto ou `ts-mls`, et réimplémenter des primitives sensibles
dans le monorepo.

## Options étudiées

### API Web Crypto directement dans les packages

Rejetée comme contrat public : elle expose des types de runtime, ne couvre pas
uniformément X25519 dans les navigateurs et rend le remplacement du fournisseur
coûteux.

### Contrat portable avec adaptateurs injectés

Retenue : les interfaces sont définies dans `@unchatjs/shared`, tandis que les
implémentations utilisent Web Crypto, le moteur MLS ou un fournisseur approuvé.

### Primitives cryptographiques maison

Rejetées. Elles augmenteraient le risque, la surface d'audit et le coût de
maintenance sans bénéfice justifié.

## Décision

Le projet définit `CryptoProvider<KeyHandle>` dans `@unchatjs/shared`.

Le contrat couvre l'aléa sécurisé, SHA-256, HKDF-SHA-256, AES-GCM, Ed25519 et
X25519. Les clés sont opaques et paramétrées par `KeyHandle` afin d'éviter de
forcer leur exportation.

`@unchatjs/client` fournit `WebCryptoProvider` comme premier adaptateur. Il
utilise uniquement Web Crypto et échoue explicitement avec `UNSUPPORTED` si une
primitive n'est pas disponible. Il n'existe aucun fallback silencieux.

Le moteur MLS `ts-mls` conserve la responsabilité de ses primitives internes
dans son adaptateur. L'ajout d'un autre fournisseur ou d'un adaptateur Node.js
nécessite les mêmes tests de contrat, une évaluation de dépendance et une ADR
si la décision modifie les garanties ou les formats.

## Justification

- Les contrats partagés restent indépendants de Node.js et du navigateur.
- Web Crypto est la primitive standard du navigateur et fournit l'aléa,
  SHA-256, HKDF et AES-GCM sans dépendance maison.
- Les limites de support Ed25519 et X25519 restent visibles au lieu d'être
  masquées par un algorithme de repli.
- Les types de clés opaques réduisent le risque d'exportation accidentelle.
- La décision reste compatible avec l'encapsulation de `ts-mls` et une future
  intégration `mls-rs`.

## Conséquences

### Positives

- frontière stable entre le code métier et les primitives ;
- vérifications de contrat réutilisables par plusieurs adaptateurs ;
- absence de primitive cryptographique réimplémentée dans Unchat ;
- erreurs et capacités explicites entre runtimes.

### Négatives et limites

- Web Crypto ne garantit pas la disponibilité uniforme de toutes les primitives
  MLS dans tous les navigateurs ;
- l'adaptateur initial ne remplace pas les primitives internes de `ts-mls` ;
- l'effacement mémoire JavaScript reste best-effort ;
- la présence d'un contrat ne constitue pas un audit de sécurité.

## Validation

- [x] Contrats exportés par `@unchatjs/shared`.
- [x] Adaptateur Web Crypto isolé dans `@unchatjs/client`.
- [x] Tests de contrat pour l'aléa, SHA-256, HKDF et AES-GCM.
- [x] Tests de comportement explicite pour Ed25519 et X25519.
- [ ] Validation de tous les runtimes de la matrice.
- [ ] Audit humain qualifié avant production.

## Références

- [RFC 5869 — HKDF](https://www.rfc-editor.org/rfc/rfc5869.html)
- [RFC 7748 — X25519](https://www.rfc-editor.org/rfc/rfc7748.html)
- [RFC 8032 — EdDSA](https://www.rfc-editor.org/rfc/rfc8032.html)
- [NIST SP 800-38D — GCM](https://csrc.nist.gov/pubs/sp/800/38/d/final)
- [Web Cryptography API](https://www.w3.org/TR/WebCryptoAPI/)
- [ADR-0002 — Suite cryptographique MLS initiale](./0002-cryptographic-suite.md)
