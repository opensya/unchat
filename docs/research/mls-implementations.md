# Étude des implémentations MLS

**Issue :** [SPEC-002](https://github.com/opensya/unchat/issues/2)
**Milestone :** M01 — Fondations techniques  
**Statut :** décision préliminaire validée  
**Date de vérification :** 17 décembre 2026

## 1. Objectif

Cette étude compare les implémentations MLS actuellement pertinentes pour une infrastructure TypeScript ciblant Node.js et les navigateurs.

Le choix doit permettre d'utiliser MLS conformément à la RFC 9420 sans réimplémenter le protocole ni les primitives cryptographiques dans le projet Opensya.

La suite cryptographique principale du projet est :

```text
MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
```

Les suites post-quantiques et X-Wing sont exclues de la première version de production. Elles peuvent être utilisées dans des expérimentations isolées.

## 2. Critères d'évaluation

- conformité à la RFC 9420 et disponibilité de vecteurs de test ;
- support de la suite MLS obligatoire ;
- gestion des KeyPackages, Welcomes, Proposals, Commits et epochs ;
- traitement des messages hors ordre et des états précédents ;
- persistance configurable des états et des secrets ;
- personnalisation des Credentials et du service d'authentification ;
- exécution dans Node.js et dans un navigateur ;
- simplicité d'intégration avec une API TypeScript ;
- qualité de la documentation et des tests ;
- licence, maintenance et provenance des dépendances ;
- existence d'audits et de vulnérabilités connues.

L'existence d'une fonctionnalité dans une bibliothèque ne remplace pas la validation de ses garanties dans notre architecture.

## 3. Implémentations étudiées

### 3.1. ts-mls

`ts-mls` est une implémentation TypeScript de MLS. Elle cible directement les navigateurs, Node.js et les environnements serverless. Elle expose une API TypeScript, des fonctions d'encodage/décodage, la gestion des groupes et plusieurs suites cryptographiques.

La bibliothèque prend en charge la suite principale du projet :

```text
MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
```

Elle propose également des suites ML-KEM, X-Wing et ML-DSA. Ces suites possèdent des identifiants de la plage privée MLS dans la documentation de `ts-mls` et ne doivent pas être utilisées comme format d'interopérabilité principal sans spécification et accord des participants.

**Avantages :**

- intégration directe dans TypeScript ;
- pas de couche Rust/WASM obligatoire ;
- API et types directement utilisables par le package client ;
- support annoncé de Node.js et des navigateurs ;
- présence de tests, de vecteurs et d'outils d'interopérabilité ;
- possibilité d'étendre le projet en TypeScript.

**Limites et risques :**

- pas d'audit de sécurité formel ;
- persistance transactionnelle, KeyStore et coordination serveur à construire par Opensya ;
- authentification métier et transparence des clés hors du moteur ;
- dépendances cryptographiques à évaluer ;
- support réel du navigateur à vérifier avec notre matrice de runtimes ;
- une vulnérabilité publiée a concerné les Commit de retrait ne contenant pas d'UpdatePath ;
- maintenance assurée par un petit nombre de contributeurs selon la politique de sécurité du projet.

**Évaluation :** meilleur candidat pour l'intégration TypeScript directe, sous réserve des tests de sécurité, d'interopérabilité et de persistance.

### 3.2. OpenMLS

[OpenMLS](https://github.com/openmls/openmls) est une implémentation Rust de MLS. Elle prend en charge la suite principale, plusieurs fournisseurs cryptographiques et une compilation WASM via une fonctionnalité JavaScript.

**Avantages :**

- implémentation Rust mature et active ;
- support de la suite principale ;
- séparation entre moteur et fournisseurs cryptographiques ;
- support WASM documenté ;
- stockage et composants de test disponibles ;
- référence utile pour l'interopérabilité.

**Limites et risques :**

- intégration indirecte dans TypeScript via WASM ;
- gestion du hasard sécurisé et du temps à fournir dans le runtime JavaScript ;
- cible WASM indiquée comme construite mais non testée dans une partie de la matrice principale ;
- coût de distribution et de maintenance supérieur à une bibliothèque TypeScript native.

**Évaluation :** alternative sérieuse et implémentation de référence pour les tests croisés, mais plus complexe à intégrer comme moteur principal du package client.

### 3.3. mls-rs

[mls-rs](https://github.com/awslabs/mls-rs) est une implémentation Rust publiée par AWS Labs. Elle annonce une conformité RFC 9420, des builds WASM, des Credentials personnalisables, des interfaces de stockage et plusieurs fournisseurs cryptographiques.

**Avantages :**

- API de haut niveau pour plusieurs identités et groupes ;
- stockage configurable ;
- support WASM ;
- fournisseurs OpenSSL, AWS-LC, RustCrypto, Web Crypto et CryptoKit ;
- extensions et Credentials personnalisables ;
- tests de conformité et d'interopérabilité.

**Limites et risques :**

- le fournisseur Web Crypto est documenté comme expérimental ;
- intégration WASM plus complexe qu'une bibliothèque TypeScript ;
- surface fonctionnelle et nombre de fournisseurs importants ;
- absence d'audit de sécurité complet par un tiers annoncée par le projet.

**Évaluation :** excellent candidat technique, mais son avantage sur `ts-mls` doit être démontré par une preuve de concept dans nos runtimes cibles.

### 3.4. MLS++

[MLS++](https://github.com/cisco/mlspp) est une implémentation C++ utilisant C++17 et OpenSSL ou BoringSSL.

**Avantages :**

- implémentation native utilisable comme référence d'interopérabilité ;
- tests et outils C++ disponibles ;
- utile pour comparer les messages binaires avec les implémentations Rust et TypeScript.

**Limites :**

- pas d'API TypeScript directe ;
- pas de chemin navigateur prêt à l'emploi ;
- nécessité de construire des bindings natifs ou WASM ;
- distribution plus complexe dans un package npm multi-runtime.

**Évaluation :** à conserver comme implémentation de comparaison, pas comme moteur principal de `@opensya/unchat-client`.

### 3.5. mls-kmp

[mls-kmp](https://github.com/vitorpamplona/mls-kmp) est une implémentation Kotlin Multiplatform qui annonce des cibles JVM, Android, Apple, Linux, JavaScript et Wasm.

**Avantages :**

- couverture multiplateforme ;
- suite MLS principale ;
- tests d'interopérabilité avec plusieurs implémentations ;
- licence MIT.

**Limites :**

- projet récent ;
- chaîne Kotlin Multiplatform nécessaire ;
- intégration TypeScript et distribution npm indirectes ;
- maturité et stabilité à observer.

**Évaluation :** candidat secondaire de comparaison, non retenu pour le moteur principal.

### 3.6. Autres implémentations

Les implémentations Kotlin/JVM et Go sont intéressantes pour la veille et l'interopérabilité. Elles ne constituent pas des candidats naturels pour un package JavaScript ciblant Node.js et les navigateurs, car elles nécessitent un runtime, un binding ou une compilation WASM supplémentaire.

La liste du groupe de travail MLS recense notamment OpenMLS, mls-rs, MLS++, ts-mls, mls-kotlin, des implémentations Go et des projets plus expérimentaux : [liste officielle des implémentations MLS](https://github.com/mlswg/mls-implementations/blob/main/implementation_list.md).

## 4. Matrice comparative

| Critère                      |                     ts-mls |                   OpenMLS |                    mls-rs |                     MLS++ |                   mls-kmp |
| ---------------------------- | -------------------------: | ------------------------: | ------------------------: | ------------------------: | ------------------------: |
| RFC 9420                     |  À valider par notre suite |                     Élevé |                     Élevé |                     Élevé | À valider par notre suite |
| TypeScript natif             |                        Oui |                       Non |                       Non |                       Non |                       Non |
| Node.js                      |                     Direct |                  Via WASM |                  Via WASM |        Binding nécessaire |               Via JS/Wasm |
| Navigateur                   |                     Direct |                  Via WASM |                  Via WASM | Binding/WASM à construire |               Via Wasm/JS |
| Suite principale             |                        Oui |                       Oui |                       Oui |                 À valider |                       Oui |
| KeyPackages et groupes       |                        Oui |                       Oui |                       Oui |                       Oui |                       Oui |
| Stockage configurable        | À fournir autour du moteur | Disponible selon provider | Disponible selon provider |                 À étudier |                 À étudier |
| Credentials personnalisables |      À vérifier et adapter |                       Oui |                       Oui |                 À étudier |                       Oui |
| Intégration npm              |                     Simple |                  Complexe |                  Complexe |                  Complexe |                  Complexe |
| Audit formel                 |                        Non |                À vérifier |               Non annoncé |                À vérifier |               Non annoncé |
| Rôle recommandé              |           Moteur principal |   Référence / alternative |    Alternative principale |          Interopérabilité |                    Veille |

## 5. Résultat de la preuve de concept utilisateur

Une preuve de concept externe a validé le chemin nominal suivant avec `ts-mls` :

1. génération des identités et KeyPackages ;
2. création d'un groupe ;
3. ajout d'un membre ;
4. traitement d'un Welcome ;
5. chiffrement et réception d'un message ;
6. sérialisation d'un état de groupe.

Cette preuve utilisait `MLS_256_XWING_AES256GCM_SHA512_Ed25519`. Elle ne suffit donc pas à valider la suite principale du projet ni les garanties de production.

Les validations suivantes restent obligatoires avec `MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519` :

- Node.js et navigateur ;
- test avec des vecteurs RFC ;
- messages dans le désordre ;
- plusieurs epochs ;
- révocation avec UpdatePath ;
- persistance après interruption ;
- concurrence de commits ;
- interopérabilité avec au moins une implémentation indépendante.

## 6. Décision

`ts-mls` est retenu comme moteur MLS initial de `@opensya/unchat-client`, sous réserve des critères de validation de l'ADR-0001.

OpenMLS et mls-rs restent des références d'interopérabilité et des alternatives techniques. MLS++ peut être utilisé comme troisième participant aux tests binaires si l'environnement de test le permet.

Cette décision ne signifie pas que `ts-mls` fournit à lui seul l'infrastructure Opensya. Les services d'identité, KeyStore, StateStore, coordination serveur, transparence, fichiers, archives et récupération restent à concevoir.

## 7. Sources consultées

- [RFC 9420 — The Messaging Layer Security Protocol](https://www.rfc-editor.org/rfc/rfc9420.html)
- [Registre IANA des suites MLS](https://www.iana.org/assignments/mls)
- [Dépôt ts-mls](https://github.com/LukaJCB/ts-mls)
- [Politique de sécurité ts-mls](https://github.com/LukaJCB/ts-mls/security)
- [Dépôt OpenMLS](https://github.com/openmls/openmls)
- [Documentation WASM OpenMLS](https://book.openmls.tech/user_manual/wasm.html)
- [Dépôt mls-rs](https://github.com/awslabs/mls-rs)
- [Dépôt MLS++](https://github.com/cisco/mlspp)
- [Dépôt mls-kmp](https://github.com/vitorpamplona/mls-kmp)
- [Liste MLS du groupe de travail](https://github.com/mlswg/mls-implementations/blob/main/implementation_list.md)
