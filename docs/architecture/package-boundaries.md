# Frontières entre les packages

**Statut :** proposé  
**Issue :** [SPEC-005](https://github.com/opensya/unchat/issues/5)
**Dernière mise à jour :** 2026-12-20

## 1. Objectif

Cette documentation définit les responsabilités et les frontières de sécurité
entre les packages du monorepo :

- `@opensya/unchat-client` : opérations E2EE et gestion de l'état MLS côté
  appareil ;
- `@opensya/unchat-server` : services de relais, de distribution et de
  publication de données publiques ou chiffrées ;
- `@opensya/unchat-shared` : contrats et types neutres partagés entre les deux
  packages.

Les règles exécutables de dépendances sont détaillées dans
[`dependency-rules.md`](./dependency-rules.md).

La séparation doit rester valable si le moteur MLS passe de `ts-mls` à
`mls-rs`, `OpenMLS` ou une autre implémentation. Le moteur est donc une
dépendance interne du client, jamais une dépendance du serveur ou de
`@opensya/unchat-shared`.

## 2. Vue d'ensemble

```mermaid
flowchart LR
    application["Application intégratrice"]
    client["@opensya/unchat-client<br/>Secrets MLS et données en clair"]
    server["@opensya/unchat-server<br/>Relais et registres"]
    shared["@opensya/unchat-shared<br/>Contrats neutres"]
    mls["Adaptateur MLS<br/>ts-mls initial"]
    storageClient[("Stockage privé<br/>identités et état MLS")]
    storageServer[("Stockage serveur<br/>données publiques et chiffrées")]
    transport["Transport applicatif"]

    application --> client
    application --> server
    client --> shared
    server --> shared
    client --> mls
    client --> storageClient
    server --> storageServer
    client --> transport
    transport --> server
```

Le lien entre le client et le serveur passe par un transport fourni ou
configuré par l'application intégratrice. Le package client ne dépend pas
directement d'un framework HTTP, WebSocket, base de données ou fournisseur
d'identité.

## 3. Responsabilités par package

### 3.1 `@opensya/unchat-client`

Le client est le seul package autorisé à manipuler les secrets cryptographiques
et les données en clair.

Il est responsable de :

- créer et charger l'identité cryptographique locale ;
- générer, signer, publier et consommer les KeyPackages via des ports ;
- créer, rejoindre et maintenir l'état des groupes MLS ;
- traiter les `Welcome`, `Commit` et messages applicatifs MLS ;
- chiffrer les messages sortants et déchiffrer les messages entrants ;
- effectuer les opérations de rotation, ajout, retrait et mise à jour ;
- sérialiser et restaurer l'état MLS via un stockage privé ;
- appliquer les politiques de sécurité et vérifier les invariants ;
- exposer à l'application les données en clair et les événements utiles.

Le client ne doit pas :

- envoyer une clé privée au serveur ;
- demander au serveur de chiffrer ou déchiffrer un message ;
- dépendre d'une implémentation concrète du transport ;
- exposer directement l'état interne du moteur MLS ;
- considérer le serveur comme une autorité de confiance cryptographique.

### 3.2 `@opensya/unchat-server`

Le serveur fournit l'infrastructure nécessaire à la livraison et à la
distribution. Il est considéré comme potentiellement curieux ou compromis,
conformément au modèle de menace.

Il est responsable de :

- enregistrer et distribuer les KeyPackages publics ;
- gérer la réservation et la consommation atomique des KeyPackages ;
- relayer les `Welcome`, `Commit` et messages applicatifs chiffrés ;
- conserver les messages en attente selon une politique de rétention ;
- fournir des curseurs, accusés de réception et mécanismes de rattrapage ;
- appliquer l'authentification applicative et les contrôles d'accès ;
- exposer les interfaces de persistance, de livraison et de transparence ;
- journaliser les événements techniques sans enregistrer de données en clair.

Le serveur ne doit jamais :

- recevoir ou persister une clé privée MLS ;
- recevoir une identité cryptographique sous une forme permettant de signer ;
- déchiffrer un `Welcome`, un `Commit` ou un message applicatif ;
- générer une signature MLS au nom d'un utilisateur ;
- devenir une dépendance d'exécution du moteur MLS client ;
- modifier silencieusement le contenu cryptographique transporté.

Le serveur peut voir certaines métadonnées nécessaires au fonctionnement du
service, par exemple des identifiants de compte, des identifiants de groupe,
des tailles, des dates et l'ordre de livraison. La réduction de ces
métadonnées relève d'une décision séparée de conception du transport.

### 3.3 `@opensya/unchat-shared`

Le package shared contient uniquement des contrats indépendants du moteur MLS
et du framework d'exécution :

- identifiants opaques et types de version ;
- enveloppes de transport ;
- références de KeyPackages ;
- accusés de réception et curseurs de livraison ;
- statuts et codes d'erreur publics ;
- contrats de ports utilisés par les packages client et serveur.

Il ne doit pas contenir :

- de clé privée ou de secret par défaut ;
- de logique de chiffrement ;
- d'import vers `ts-mls`, `mls-rs`, `OpenMLS` ou une autre bibliothèque MLS ;
- d'accès à Node.js, au DOM, à une base de données ou au réseau ;
- de logique métier spécifique à une application intégratrice.

## 4. Graphe de dépendances autorisé

| Source                   | Dépendance autorisée                                                | Dépendance interdite                                                              |
| ------------------------ | ------------------------------------------------------------------- | --------------------------------------------------------------------------------- |
| `@opensya/unchat-client` | `@opensya/unchat-shared`, adaptateur MLS injecté, ports d'exécution | `@opensya/unchat-server` directement, base de données concrète, transport concret |
| `@opensya/unchat-server` | `@opensya/unchat-shared`, ports de persistance et de livraison      | `@opensya/unchat-client`, moteur MLS, clé privée, logique de déchiffrement        |
| `@opensya/unchat-shared` | API standard du langage uniquement                                  | client, serveur, moteur MLS, framework, fournisseur cloud                         |
| Application intégratrice | client, serveur, adaptateurs d'infrastructure                       | accès direct aux secrets internes du client                                       |

La dépendance entre client et serveur est une dépendance de protocole, pas une
dépendance de package. L'application ou une couche d'intégration transporte
les enveloppes entre eux.

## 5. Ports d'intégration

Les ports suivants sont définis par les packages et implémentés par
l'application ou son infrastructure :

| Port                  | Package consommateur | Fonction                                        |
| --------------------- | -------------------- | ----------------------------------------------- |
| `MlsEngineAdapter`    | Client               | Abstraire le moteur MLS concret                 |
| `IdentityStore`       | Client               | Persister les identités et credentials locaux   |
| `KeyStore`            | Client               | Protéger les clés privées et KeyPackages locaux |
| `StateStore`          | Client               | Sauvegarder et restaurer les états de groupes   |
| `DeliveryService`     | Client / serveur     | Transporter les objets publics ou chiffrés      |
| `KeyPackageRegistry`  | Serveur              | Publier, réserver et consommer les KeyPackages  |
| `MessageQueue`        | Serveur              | Stocker et distribuer les messages chiffrés     |
| `TransparencyService` | Client / serveur     | Vérifier les associations et preuves publiées   |

Les interfaces de ports ne doivent pas imposer un mécanisme de stockage ou de
transport. Une implémentation mémoire peut être utilisée dans les tests, mais
elle ne constitue pas une protection suffisante pour la production.

## 6. Flux autorisés

### Publication d'un KeyPackage

1. Le client génère et signe localement un KeyPackage.
2. Le client transmet au serveur uniquement la représentation publique et les
   métadonnées nécessaires à la sélection.
3. Le serveur enregistre le KeyPackage et renvoie un identifiant de
   réservation ou de publication.
4. Le serveur ne reçoit jamais la clé privée correspondante.

### Envoi d'un message

1. Le client chiffre le contenu avec son état MLS local.
2. Le client remet au transport une enveloppe chiffrée.
3. Le serveur stocke ou relaie cette enveloppe sans la déchiffrer.
4. Le client destinataire vérifie, déchiffre et remet le contenu à
   l'application.

### Modification du groupe

1. Le client autorisé crée localement la proposition ou le commit.
2. Le serveur relaie le commit et le `Welcome` éventuel comme données opaques.
3. Chaque client valide et applique la transition à son propre état MLS.
4. Le serveur ne décide pas de l'état cryptographique du groupe.

## 7. Règles d'API publique

- Les exports publics de chaque package passent par son `src/index.ts`.
- Les modules internes ne sont pas exposés par des chemins secondaires sans
  décision d'architecture.
- Les types partagés doivent être versionnables et sérialisables sans exposer
  d'implémentation interne.
- Les erreurs publiques ne doivent pas contenir de secret, de clé ou de texte
  en clair issu d'un autre membre.
- Les interfaces client doivent accepter des ports injectés afin de rester
  compatibles avec Node.js, navigateur, worker et environnement serveur.
- Toute dépendance d'un package vers un autre doit être visible dans son
  `package.json` et couverte par un test de frontière.

## 8. Tests de frontière attendus

- Le package shared se compile sans dépendance vers client, serveur ou moteur
  MLS.
- Le package server se compile sans importer le package client ni `ts-mls`.
- Le package client peut remplacer l'adaptateur MLS sans changer son API
  publique.
- Aucun test serveur ne nécessite une clé privée ou un message en clair.
- Un test d'intégration vérifie qu'une enveloppe produite par le client peut
  être relayée par le serveur sans que le serveur puisse la déchiffrer.
- Un test vérifie que les dépendances interdites ne réapparaissent pas dans le
  graphe des imports.

## 9. Évolutions hors périmètre

Cette spécification ne fixe pas encore :

- le framework HTTP ou WebSocket ;
- le fournisseur de stockage ;
- le format final des endpoints ;
- la stratégie de Key Transparency ;
- le mécanisme exact de protection matérielle des clés ;
- le choix définitif du moteur MLS.

Ces décisions doivent respecter les frontières décrites ici.
