# ADR-0010 — Cycle de vie local des KeyPackages

- **Statut :** Accepté sous conditions
- **Date :** 2026-12-21
- **Issue :** [SPEC-018](https://github.com/opensya/unchat/issues/28)

## Contexte

Un ajout MLS asynchrone utilise un KeyPackage public alors que la partie
privée correspondante doit rester sur l'appareil destinataire. Le projet doit
éviter les incohérences public/privé et la réutilisation d'un package déjà
utilisé.

## Décision

Le contrat partagé définit le KeyPackage public, la suite MLS autorisée et les
états `available`, `reserved`, `consumed`, `expired` et `revoked`. Le package
client implémente `MlsKeyPackageService` :

- génération et vérification via un port d'adaptateur MLS ;
- publication de la seule partie publique ;
- réservation avec identifiant d'opération ;
- consommation à usage unique via callback ;
- effacement best-effort de la partie privée ;
- refus des packages expirés, révoqués, consommés ou incohérents.

## Alternatives écartées

- Exposer directement la partie privée : cela multiplierait les copies et
  rendrait son effacement impossible à contrôler.
- Remettre une réservation expirée à l'état disponible : un demandeur peut
  avoir conservé une référence ancienne ; la réutilisation serait ambiguë.
- Implémenter le format `ts-mls` dans `@unchatjs/shared` : cela empêcherait le
  remplacement futur du moteur MLS.

## Conséquences

Le client contrôle le cycle de vie local et les adaptateurs restent
interchangeables. La réservation atomique entre plusieurs clients et la
publication distribuée nécessitent encore un registre serveur, prévu dans
M05. Le contrôle de mémoire reste best-effort en JavaScript.
