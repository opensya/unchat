# ADR-0007 — Protection du matériel cryptographique en JavaScript

- **Statut :** Accepté sous conditions
- **Date :** 2026-12-21
- **Issue :** [SPEC-015](https://github.com/opensya/unchat/issues/25)

## Contexte

Le client doit générer de l'aléa sûr et limiter la durée de vie des clés,
nonces et secrets temporaires. JavaScript ne permet toutefois pas de garantir
l'effacement physique de toutes les copies mémoire.

## Décision

Le projet définit dans `@unchatjs/shared` les ports `SecureRandomPort` et
`SecretMaterialPort`. Le client fournit un adaptateur Web Crypto pour l'aléa et
utilise un effacement en place best-effort, avec nettoyage garanti par
`finally` autour des opérations synchrones et asynchrones.

Les clés Web Crypto sont non exportables par défaut lorsque l'API et le moteur
le permettent. Les secrets octet par octet sont consommés via `SecretBuffer`
ou effacés explicitement après leur dernière utilisation.

## Alternatives écartées

- `Math.random` et les générateurs déterministes : ils ne fournissent pas
  l'entropie requise.
- Une promesse d'effacement physique : elle serait fausse en JavaScript.
- Un registre global de secrets : il augmenterait la durée de vie et le nombre
  de copies.
- Une implémentation de primitives cryptographiques dans le projet : les
  primitives restent déléguées au runtime et au moteur MLS.

## Conséquences

Les adaptateurs doivent documenter les copies qu'ils créent et appliquer la
consommation des valeurs retournées par le moteur. Les tests vérifient
l'effacement des buffers possédés, l'absence de secret dans les erreurs et
l'utilisation d'une source Web Crypto. Ils ne peuvent pas vérifier les copies
internes du moteur JS ou des primitives natives.
