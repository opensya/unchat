# Architecture cryptographique

**Issue :** [SPEC-003](https://github.com/opensya/unchat/issues/3)
**Statut :** spécification initiale basée sur la branche `v0`

## 1. Décision générale

Toutes les conversations sont représentées par un groupe MLS. Une conversation directe ne constitue pas un protocole différent : elle applique une politique limitant le nombre de membres.

Le moteur MLS est encapsulé derrière un adaptateur indépendant du moteur choisi. La première implémentation cible `ts-mls`, mais l'architecture doit permettre l'intégration future d'OpenMLS/WASM ou de `mls-rs` sans modifier l'API applicative.

```mermaid
flowchart TB
    application["Application intégratrice"] --> client["Package client"]
    client --> room["MlsEngineAdapter / Room"]
    room --> engine["Adaptateur de moteur MLS"]
    engine --> mls["Moteur MLS concret"]
    room --> auth["AuthenticationService"]
    room --> identity["IdentityStore"]
    room --> keys["KeyStore"]
    room --> state["StateStore"]
    room --> delivery["Port de livraison"]
    server["Package serveur"] --> delivery
    delivery --> ciphertext["Messages MLS chiffrés"]
```

## 2. Suite cryptographique

La suite par défaut est :

```text
MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
```

La suite X-Wing peut rester dans les expérimentations, mais elle n'est pas la suite de production ni la suite d'interopérabilité de la première version.

Le projet ne réimplémente pas X25519, Ed25519, HPKE, HKDF, AES-GCM ou MLS. Il consomme les implémentations fournies par le moteur et ses fournisseurs cryptographiques.

## 3. Responsabilités du client

Le package client est le seul composant autorisé à manipuler les secrets privés. Il doit :

- créer les identités et Credentials ;
- générer et conserver les KeyPackages privés ;
- vérifier les identités et KeyPackages distants ;
- créer, rejoindre et charger les groupes ;
- produire et traiter les Proposals, Commits et Welcomes ;
- chiffrer et déchiffrer les messages ;
- faire évoluer et persister les états ;
- appliquer la révocation cryptographique ;
- effacer les secrets consommés selon les limites du runtime.

## 4. Responsabilités du serveur

Le package serveur ne reçoit aucun secret privé. Il coordonne :

- les identités publiques et appareils enregistrés ;
- la publication et réservation des KeyPackages ;
- la distribution des messages MLS ;
- la coordination atomique des epochs ;
- le rejet des transitions obsolètes ;
- le rattrapage des appareils déconnectés ;
- les informations et preuves de transparence.

La validation cryptographique finale d'un message ou d'un Commit appartient au client.

## 5. Contrat de l'adaptateur

L'adaptateur fournit une frontière stable autour d'un moteur MLS. Il expose au minimum :

- métadonnées du moteur et de la suite ;
- capacités effectivement disponibles ;
- création et jonction d'un groupe ;
- ajout, retrait et renouvellement de membres ;
- chiffrement, déchiffrement et traitement des messages ;
- sérialisation et restauration contrôlée ;
- traduction des erreurs du moteur vers des erreurs de package stables.

L'adaptateur ne doit pas exposer les types internes du moteur dans l'API publique du package client.

## 6. États et transitions

Une room possède au minimum les états suivants :

- `empty` : aucun groupe chargé ;
- `ready` : groupe chargé et sans Commit local en attente ;
- `commit-pending` : Commit produit mais pas encore accepté ou rejeté par la coordination ;
- `disposed` : aucune opération n'est autorisée.

Un Commit local produit deux états candidats :

- `onAccept` : état à adopter si le serveur accepte la transition ;
- `onReject` : état à adopter si le serveur la rejette, afin de préserver la progression locale nécessaire et d'éviter la réutilisation de secrets.

La room interdit les opérations concurrentes et bloque les nouvelles transitions tant que le Commit précédent n'a pas été confirmé ou rejeté.

La fermeture par `dispose()` marque la room comme `disposed`, arrête sa file
d'opérations, détache ses métadonnées et efface les deux états candidats du
Commit en attente via `SecretMaterialPort`. Elle ne supprime pas le snapshot
déjà persisté : la destruction du stockage et la fermeture d'une instance sont
deux opérations distinctes. Toute opération ultérieure sur l'instance fermée
doit échouer explicitement.

## 7. Persistance

La persistance est un port fourni par l'application. L'écriture d'un nouvel état doit être atomique par rapport à l'epoch attendu.

Un snapshot doit contenir au minimum :

- identifiant du moteur et version de format ;
- identifiant du groupe ;
- epoch ;
- politique de room ;
- nombre de membres ;
- état MLS opaque.

La restauration avec un moteur ou un format incompatible doit échouer explicitement.

## 8. Séparation des couches

```text
API client
  -> Room / orchestration
    -> MlsEngineAdapter
      -> Adaptateur ts-mls
        -> ts-mls

Ports transverses : AuthenticationService, IdentityStore, KeyStore, StateStore,
DeliveryService et TransparencyService.
```

Le moteur ne connaît ni la base de données, ni HTTP, ni WebSocket, ni le modèle métier des conversations.

## 9. Garanties et limites

Cette architecture protège les secrets contre le serveur si les adaptateurs sont correctement implémentés. Elle ne protège pas contre une application cliente ou un appareil autorisé compromis. Elle ne fournit pas encore Key Transparency, chiffrement de fichiers, archives ou récupération : ces composants feront l'objet de spécifications dédiées.
