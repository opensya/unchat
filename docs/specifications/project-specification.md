# Spécification du projet Unchat

**Statut :** spécification de référence  
**Issue :** [SPEC-012](https://github.com/opensya/unchat/issues/12)

## 1. Objectif

Unchat fournit une infrastructure JavaScript permettant à une application
intégratrice de construire des communications de bout en bout chiffrées. Le
contenu est chiffré et déchiffré côté client ; le serveur transporte et stocke
des données opaques sans détenir les clés privées des participants.

Cette spécification décrit les décisions et le périmètre de référence. Les
détails opérationnels restent dans les documents spécialisés liés ci-dessous.

## 2. Principes non négociables

- Le protocole MLS est utilisé via une implémentation existante et un
  adaptateur ; le projet ne réimplémente pas les primitives cryptographiques
  sans justification exceptionnelle.
- Les erreurs cryptographiques, les états invalides et les incompatibilités ne
  déclenchent aucun fallback silencieux.
- Les clés privées, plaintexts, tokens et secrets restent hors du serveur et
  hors des journaux.
- Les frontières entre `shared`, `client` et `server` sont explicites et
  vérifiées.
- Les ports de stockage, transport et authentification sont injectés.
- Les garanties sont conditionnelles et leurs limites sont documentées.

## 3. Architecture et packages

La séparation des packages est définie dans
[les frontières de packages](../architecture/package-boundaries.md) et les
règles de dépendances dans
[dependency-rules.md](../architecture/dependency-rules.md).

- `@unchatjs/shared` contient les contrats neutres, types, statuts et
  interfaces partagés.
- `@unchatjs/client` contient l'intégration côté appareil et l'adaptateur du
  moteur MLS.
- `@unchatjs/server` contient les contrats de livraison et composants qui ne
  déchiffrent pas les messages.

## 4. État réel et périmètre actuel

Les packages sont initialisés et exposent leurs points d'entrée publics. Les
outils de build, de qualité, de tests, de packaging et de documentation sont en
place. Les fonctionnalités suivantes restent à implémenter ou à valider avant
une revendication de production :

- intégration complète de `ts-mls` dans le client ;
- gestion complète des groupes, epochs, Welcomes, Commits et messages ;
- persistance transactionnelle et récupération contrôlée des états ;
- autorisation et révocation des appareils ;
- transport et stockage concrets de l'application intégratrice ;
- chiffrement des fichiers et archives ;
- transparence des clés et interopérabilité avec une autre implémentation MLS ;
- audit indépendant et validation exhaustive des vecteurs RFC.

Une fonctionnalité non présente dans le code ne doit pas être décrite comme
disponible dans le README, les exemples ou l'API publique.

## 5. Compatibilité et distribution

Les packages ciblent Node.js et les navigateurs modernes selon la
[matrice de compatibilité](../compatibility/runtime-matrix.md). La distribution
npm utilise les packages `@unchatjs/*`, ESM et `tsdown`, avec un versioning
piloté par Changesets selon la
[stratégie de distribution](../architecture/distribution.md).

## 6. Validation

Les changements doivent respecter les conventions de développement, les règles
de dépendances et la [stratégie de tests](../testing/testing-strategy.md). La
CI exécute les contrôles décrits dans
[`continuous-integration.md`](../ci/continuous-integration.md).

## 7. Décisions et questions ouvertes

Les décisions acceptées sont conservées dans les ADR. Les décisions non
résolues doivent rester explicites dans un document spécialisé ou une issue,
avec leur impact et leur condition de résolution. Une nouvelle décision
d'architecture doit créer ou mettre à jour une ADR selon le
[modèle ADR](../adr/template.md).

## Références normatives

- [RFC 9420 — Messaging Layer Security](https://www.rfc-editor.org/rfc/rfc9420.html)
- [RFC 9750 — MLS Architecture](https://www.rfc-editor.org/rfc/rfc9750.html)
- [RFC 9180 — HPKE](https://www.rfc-editor.org/rfc/rfc9180.html)
- [RFC 5869 — HKDF](https://www.rfc-editor.org/rfc/rfc5869.html)
- [RFC 7748 — X25519](https://www.rfc-editor.org/rfc/rfc7748.html)
- [RFC 8032 — EdDSA](https://www.rfc-editor.org/rfc/rfc8032.html)
- [RFC 9106 — Argon2](https://www.rfc-editor.org/rfc/rfc9106.html)
- [FIPS 197 — AES](https://csrc.nist.gov/pubs/fips/197/final)
- [NIST SP 800-38D — GCM](https://csrc.nist.gov/pubs/sp/800/38/d/final)
- [Web Cryptography API](https://www.w3.org/TR/WebCryptoAPI/)
