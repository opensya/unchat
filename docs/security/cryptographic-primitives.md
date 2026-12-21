# Politique des primitives cryptographiques

**Statut :** accepté sous conditions  
**Issue :** [SPEC-014](https://github.com/opensya/unchat/issues/24)  
**ADR :** [ADR-0006](../adr/0006-cryptographic-provider.md)

## 1. Règle générale

Unchat ne réimplémente pas X25519, Ed25519, HPKE, HKDF, AES-GCM ou MLS. Les
primitives sont fournies par Web Crypto, par le moteur MLS ou par une
dépendance spécialisée approuvée. Une dépendance cryptographique est soumise à
la [politique d'évaluation des dépendances](dependency-policy.md).

Les contrats portables sont définis dans `@unchatjs/shared`. Les
implémentations concrètes restent derrière un adaptateur de runtime ou de
fournisseur dans le package consommateur.

## 2. Contrat portable

Le contrat `CryptoProvider` définit :

- une source d'aléa cryptographiquement sûre ;
- SHA-256 ;
- HKDF-SHA-256 ;
- AES-128-GCM et AES-256-GCM ;
- génération, signature et vérification Ed25519 ;
- génération et accord de clé X25519 ;
- des capacités déclarées et des erreurs stables.

Les clés sont représentées par un type opaque paramétré. Le contrat ne force
jamais l'exportation d'une clé privée en octets.

## 3. Adaptateurs

### Web Crypto

`WebCryptoProvider` est l'adaptateur initial. Il utilise exclusivement
`globalThis.crypto` et `SubtleCrypto`. Il ne fournit aucun fallback Node.js,
JavaScript ou bibliothèque maison.

Il couvre directement l'aléa, SHA-256, HKDF et AES-GCM. Ed25519 et X25519 sont
dépendants du runtime et ne sont pas déclarés comme capacités garanties ; si
une version de navigateur ou de Node.js les expose, l'adaptateur peut les
utiliser, sinon l'opération échoue avec `CryptoProviderError` de code
`UNSUPPORTED`. Cette absence ne doit pas être contournée par un algorithme
différent.

### Moteur MLS

`ts-mls` reste responsable de ses primitives internes dans son adaptateur MLS.
Le contrat portable n'autorise pas l'application à manipuler directement les
types internes du moteur. La suite MLS de référence reste
`MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519`.

### Node.js et autres fournisseurs

Aucun adaptateur Node.js spécifique ni adaptateur `@noble/curves` n'est déclaré
comme production dans cette issue. Une future implémentation devra respecter le
même contrat, documenter ses versions et passer les tests de contrat sans
affaiblir les garanties.

## 4. Formats et invariants

- Toutes les données binaires sont des `Uint8Array` et sont copiées à la
  frontière lorsqu'un fournisseur pourrait les modifier.
- Les nonces AES-GCM ont exactement 12 octets.
- Le tag AES-GCM de 128 bits est inclus dans le ciphertext retourné.
- L'authenticated data est authentifiée mais n'est pas chiffrée.
- HKDF retourne exactement la longueur demandée, dans la limite de SHA-256.
- Les résultats de déchiffrement ne sont remis à l'appelant qu'après
  authentification réussie.
- Les messages d'erreur publics ne contiennent aucune clé, donnée en clair ou
  détail sensible du fournisseur.

## 5. Algorithmes interdits

- `Math.random` ou un générateur déterministe pour un secret ;
- chiffrement sans authentification ;
- nonce AES-GCM réutilisé avec une même clé ;
- SHA-1, MD5 ou algorithme non autorisé pour un nouveau format ;
- fallback silencieux en cas de primitive indisponible ;
- export de clé privée uniquement pour contourner une limite d'API ;
- primitive cryptographique écrite dans le projet sans ADR et revue humaine
  qualifiée.

## 6. Validation

Les tests de contrat de `WebCryptoProvider` couvrent l'aléa, SHA-256, HKDF,
AES-GCM, l'authentification des données altérées et le comportement explicite
des runtimes pour Ed25519 et X25519. Les tests ne transforment pas un runtime
qui retourne `UNSUPPORTED` en runtime compatible MLS.

Cette politique ne constitue pas un audit cryptographique indépendant.
