# ADR-0011 — Autorisation et révocation cryptographiques des appareils

- **Statut :** Accepté sous conditions
- **Date :** 2026-12-21
- **Issue :** [SPEC-019](https://github.com/opensya/unchat/issues/29)

## Contexte

Une identité métier peut être utilisée sur plusieurs appareils. Une simple
révocation administrative ne retire pas un appareil des groupes MLS et ne
l'empêche pas de signer localement avec une clé encore disponible.

## Décision

L'autorisation exige une preuve signée par le nouvel appareil et une preuve
signée par un appareil déjà autorisé, toutes deux liées à un défi unique. Le
client conserve un état public par appareil et délègue la révocation au moteur
MLS par `DeviceRevocationPort`.

La clé locale n'est invalidée qu'après validation des transitions MLS de
retrait. Toute tentative de révocation concurrente ou de réautorisation d'un
appareil révoqué est refusée.

## Alternatives écartées

- Autoriser avec un simple identifiant utilisateur : aucune preuve de
  possession ni d'approbation ne serait fournie.
- Marquer l'appareil révoqué dans un registre sans Commit MLS : l'appareil
  pourrait encore déchiffrer les futures epochs ou injecter des messages.
- Effacer la clé locale avant la transition MLS : une panne laisserait un
  appareil partiellement géré et pourrait empêcher la coordination du retrait.

## Conséquences

Le flux est indépendant du moteur MLS et peut être adapté à `ts-mls` ou
`mls-rs`. La révocation distribuée, la transparence des clés et l'annuaire
public restent hors périmètre. La protection mémoire demeure best-effort dans
le runtime JavaScript.
