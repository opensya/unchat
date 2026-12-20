# ADR-0003 — Séparation des packages client et serveur

- **Statut :** accepté
- **Date :** 2026-12-20
- **Issue :** [SPEC-005](https://github.com/opensya/unchat/issues/5)
- **Décideurs :** Opensya

## Contexte

Le projet fournit une infrastructure de chiffrement de bout en bout utilisable
dans plusieurs environnements JavaScript. Le client doit conserver les secrets
MLS et effectuer les opérations cryptographiques. Le serveur doit pouvoir
relayer et stocker les données nécessaires sans devenir capable de lire les
messages.

Le monorepo contient trois packages :

- `@opensya/unchat-client` ;
- `@opensya/unchat-server` ;
- `@opensya/unchat-shared`, réservé aux contrats neutres internes.

## Décision

Nous séparons explicitement les responsabilités :

1. `@opensya/unchat-client` possède l'identité cryptographique locale, l'état
   MLS, le chiffrement et le déchiffrement.
2. `@opensya/unchat-server` fournit le relais, les registres publics, la
   livraison et la persistance de données publiques ou chiffrées.
3. `@opensya/unchat-shared` ne contient que des types et contrats indépendants
   de la cryptographie et de l'infrastructure.
4. Le client et le serveur communiquent par des enveloppes de protocole au
   travers d'un transport injecté ; ils ne dépendent pas directement l'un de
   l'autre.
5. Le moteur MLS est encapsulé derrière l'adaptateur du client.

## Conséquences positives

- Le serveur ne devient pas un point de déchiffrement central.
- Le moteur MLS peut être remplacé sans modifier le contrat serveur.
- Les packages peuvent cibler des environnements différents.
- Les tests de sécurité peuvent vérifier les frontières indépendamment.
- L'application intégratrice garde le contrôle du transport et de la
  persistance.

## Conséquences négatives

- Les contrats d'enveloppes et de ports doivent être versionnés avec soin.
- Une partie de l'intégration est à la charge de l'application utilisatrice.
- Les tests d'intégration doivent couvrir le transport entre packages.
- Certaines fonctionnalités serveur nécessitent des métadonnées qui ne sont
  pas entièrement masquées par le chiffrement de contenu.

## Alternatives écartées

### Un package unique client/serveur

Écarté : cette approche augmente le risque d'importer accidentellement la
cryptographie ou les secrets dans le code serveur et rend les déploiements
moins indépendants.

### Un serveur qui détient l'état MLS

Écarté : cela contredirait l'objectif de chiffrement de bout en bout et
transformerait le serveur en autorité de déchiffrement.

### Des types dupliqués dans client et serveur

Écarté : la duplication favorise les divergences de format. Les contrats
neutres sont centralisés dans `@opensya/unchat-shared`.

## Vérification

Cette décision sera vérifiée par :

- la configuration des dépendances workspace ;
- des tests d'import entre packages ;
- une analyse automatisée des dépendances interdites ;
- les tests d'intégration client/serveur prévus dans les issues suivantes.
