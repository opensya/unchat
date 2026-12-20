# Flux protocolaires

**Issue :** [SPEC-003](https://github.com/opensya/unchat/issues/3)

Les flux suivants décrivent les échanges entre appareils et service de livraison. Le serveur transporte et coordonne les données, mais ne déchiffre pas le contenu.

## 1. Création hors ligne et ajout

```mermaid
sequenceDiagram
    participant A as Appareil A
    participant S as Service de livraison
    participant B as Appareil B hors ligne

    B->>S: publier KeyPackage public
    A->>S: récupérer KeyPackage public de B
    A->>A: vérifier Credential et KeyPackage
    A->>A: créer Proposal / Commit / Welcome
    A->>S: soumettre Commit avec epoch attendu
    S-->>A: transition acceptée ou rejetée
    A->>A: persister l'état accepté ou rejeté
    A->>S: publier Welcome pour B
    A->>S: publier messages MLS chiffrés
    B->>S: récupérer Welcome et messages
    B->>B: initialiser son état avec le Welcome
    B->>B: déchiffrer les messages accessibles
```

## 2. Message applicatif

```mermaid
sequenceDiagram
    participant A as Expéditeur
    participant S as Serveur
    participant B as Destinataire

    A->>A: chiffrer avec l'état MLS courant
    A->>A: persister le nouvel état
    A->>S: transmettre message MLS chiffré
    S->>B: distribuer message MLS
    B->>B: vérifier groupe, epoch et authenticité
    B->>B: déchiffrer et persister l'état
    B-->>B: remettre le clair à l'application
```

## 3. Commit et coordination d'epoch

```mermaid
sequenceDiagram
    participant A as Membre initiateur
    participant S as Coordinateur
    participant B as Autres membres

    A->>A: produire Commit depuis epoch E
    A->>A: conserver onAccept et onReject
    A->>S: soumettre Commit avec expectedEpoch = E
    alt Commit accepté
        S-->>A: accepté
        A->>A: persister onAccept à epoch E+1
        S->>B: distribuer Commit
        B->>B: valider et appliquer Commit
    else Commit obsolète ou refusé
        S-->>A: rejeté
        A->>A: persister onReject à epoch E
        A->>S: récupérer les transitions manquantes
    end
```

## 4. Rattrapage

Un appareil hors ligne récupère les commits manquants, les trie par epoch et les applique sans sauter silencieusement une transition.

```text
État local : E4
Messages reçus : E6, E5, E7

Ordre d'application : E5 -> E6 -> E7
État final attendu : E7
```

Un Commit ancien ou déjà appliqué est traité comme un rejeu tardif. Un Commit qui nécessite une transition intermédiaire est conservé en attente ou déclenche une resynchronisation explicite.

## 5. Révocation

```mermaid
sequenceDiagram
    participant A as Membre autorisé
    participant S as Serveur
    participant R as Appareil révoqué
    participant G as Autres membres

    A->>A: produire Remove pour R
    A->>S: soumettre Commit avec UpdatePath
    S-->>A: accepter la transition
    A->>A: persister la nouvelle epoch
    S->>G: distribuer Commit
    G->>G: appliquer et persister la nouvelle epoch
    S->>R: ne plus distribuer les nouveaux messages
    Note over R,G: R ne doit pas déchiffrer les messages des nouvelles epochs
```

## 6. Restauration

La restauration lit un snapshot local, vérifie le moteur, le format, le groupe et l'epoch, puis reconstruit l'état. Un snapshot incompatible ou plus ancien que l'état connu doit être refusé.

La récupération d'un appareil perdu ne doit pas restaurer naïvement un état MLS actif. Elle doit créer ou réautoriser un appareil puis le réintégrer dans les groupes. Les archives historiques utilisent un flux séparé.

## 7. Flux exclus

Le serveur ne reçoit jamais :

- les clés privées ;
- les secrets de groupe ;
- les clés de fichiers en clair ;
- les clés de récupération en clair ;
- les messages applicatifs en clair.
