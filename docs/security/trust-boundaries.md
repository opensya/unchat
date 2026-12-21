# Frontières de confiance

**Statut :** spécification initiale  
**Issue :** S[SPEC-001](https://github.com/opensya/unchat/issues/1)

## 1. Vue d'ensemble

L'infrastructure sépare les opérations exécutées sur les appareils des opérations de coordination exécutées par le serveur.

```mermaid
flowchart TB
    subgraph appareil["Appareil autorisé"]
        app["Application intégratrice"]
        client["@opensya/unchat-client"]
        secrets[("Clés privées<br/>État MLS<br/>Données en clair")]
        app --> client
        client --> secrets
    end

    subgraph serveur["Infrastructure serveur"]
        server["@opensya/unchat-server"]
        public[("Registres publics<br/>KeyPackages<br/>Messages chiffrés")]
        server --> public
    end

    client <-->|"Transport applicatif<br/>Données publiques et chiffrées"| server
    identity["Service de vérification d'identité"] -. "preuves / associations" .-> client
    attacker["Serveur compromis ou attaquant réseau"] -. "contrôle potentiel" .-> server
```

## 2. Zone de confiance de l'appareil

Cette zone contient :

- les données avant chiffrement ;
- les clés privées de l'appareil ;
- les secrets MLS et secrets d'epoch ;
- les clés privées des KeyPackages ;
- les états persistés ;
- les clés de fichiers, d'archives et de récupération pendant leur utilisation.

Le package client doit considérer le stockage local et l'environnement JavaScript selon leurs garanties réelles. IndexedDB, une variable JavaScript ou un fichier local ne constituent pas automatiquement un coffre-fort matériel.

Les clés privées ne doivent pas être exportées vers le serveur. Les journaux, erreurs et métriques ne doivent pas contenir de secrets ou de données en clair par défaut.

## 3. Zone de l'application intégratrice

L'application intégratrice contrôle notamment :

- l'authentification métier ;
- l'autorisation des utilisateurs ;
- le transport ;
- les adaptateurs de persistance ;
- les notifications et l'interface ;
- la politique d'accès à l'historique.

Elle reçoit les données après déchiffrement et doit donc être considérée comme faisant partie du périmètre de confiance local. Le package ne peut pas empêcher une application intégratrice malveillante de copier les données qu'elle reçoit.

## 4. Zone serveur

Le serveur peut conserver ou distribuer :

- les identités et clés publiques selon la politique retenue ;
- les KeyPackages publics ;
- les réservations et statuts de KeyPackages ;
- les informations de groupe nécessaires à la coordination ;
- les Proposals, Commits, Welcomes et messages chiffrés ;
- les enveloppes de fichiers et d'archives ;
- les preuves de transparence.

Le serveur ne doit pas recevoir :

- les clés privées ;
- les secrets MLS ;
- les clés de fichiers en clair ;
- les clés de récupération en clair ;
- les données applicatives en clair.

Le serveur n'est pas autorisé à décider seul de l'identité d'une clé, de la validité cryptographique finale d'un commit ou du droit d'un appareil à déchiffrer un contenu.

## 5. Frontière client / serveur

Les échanges entre client et serveur passent par les contrats versionnés du projet. Ils peuvent contenir des structures publiques ou chiffrées, mais jamais les secrets privés du client.

Le client doit vérifier, avant utilisation :

- le format et la version ;
- l'identité du groupe ;
- l'epoch attendu ;
- les signatures et Credentials ;
- l'authenticité des KeyPackages ;
- l'absence de réutilisation interdite ;
- les preuves de transparence disponibles ;
- la compatibilité avec son état persistant.

Le serveur peut coordonner une transition, mais la validation cryptographique finale appartient au client.

## 6. Frontière identité métier / identité cryptographique

L'identifiant d'un utilisateur dans l'application ne constitue pas automatiquement un Credential MLS. L'application ou son service d'identité doit fournir une association vérifiable entre :

```text
utilisateur métier
    -> appareil autorisé
        -> Credential
            -> clés publiques
                -> KeyPackages
```

La modification d'une association doit être détectable selon la politique de transparence retenue. Une simple réponse du serveur n'est pas suffisante contre un serveur malveillant.

## 7. Frontière MLS / fichiers et archives

MLS protège les communications et les opérations de groupe. Les fichiers volumineux, archives et sauvegardes utilisent des clés dédiées, protégées par des enveloppes MLS ou par un mécanisme de récupération explicitement autorisé.

Les clés d'archive ne doivent pas être confondues avec les secrets d'epoch MLS. Un nouvel appareil peut recevoir une archive autorisée sans recevoir les anciennes clés MLS actives.

## 8. Frontière persistance / état vivant

Le StateStore et le KeyStore sont des ports de confiance critiques. Ils doivent fournir les garanties documentées d'atomicité, de version, de concurrence et de récupération après interruption.

Un adaptateur qui ne peut pas garantir ces propriétés doit le déclarer. Le client doit refuser les opérations qui risqueraient de réutiliser un état cryptographique consommé.

## 9. Frontière dépendances / code du projet

Le moteur MLS, les fournisseurs cryptographiques, les modules WASM et les dépendances de compilation font partie de la chaîne de confiance. Leur provenance, licence, version, intégrité, maintenance et éventuels audits doivent être documentés.

Une dépendance compromise peut exécuter du code dans le même environnement que les secrets. La sécurité du protocole ne compense pas une chaîne de distribution compromise.

## 10. Flux de données sensibles

| Flux               | Sens              | Contenu autorisé                  | Contenu interdit              |
| ------------------ | ----------------- | --------------------------------- | ----------------------------- |
| Message applicatif | client → serveur  | message chiffré                   | message en clair              |
| Commit / Welcome   | client ↔ serveur  | structure MLS conforme            | clé privée, secret d'epoch    |
| KeyPackage         | client → serveur  | partie publique                   | clé privée correspondante     |
| Fichier            | client → stockage | ciphertext et descripteur protégé | clé de fichier en clair       |
| Archive            | client → stockage | archive chiffrée                  | données d'historique en clair |
| Récupération       | client ↔ stockage | enveloppe chiffrée                | clé de récupération en clair  |
| Preuve d'identité  | service → client  | preuve et métadonnées publiques   | secret de déchiffrement       |

## 11. Responsabilités par zone

| Zone                  | Responsabilité principale                 | Ne doit pas être supposée            |
| --------------------- | ----------------------------------------- | ------------------------------------ |
| Client                | Générer, utiliser et protéger les secrets | invulnérable à un appareil compromis |
| Serveur               | Stocker, distribuer et coordonner         | autorité de déchiffrement            |
| Application           | Authentifier, autoriser, transporter      | transparente ou sûre par défaut      |
| KeyStore / StateStore | Persister selon contrat                   | coffre-fort sécurisé sans preuve     |
| Service d'identité    | Associer et publier des identités         | honnêteté sans vérification          |
| Dépendances           | Fournir des primitives conformes          | auditées automatiquement             |

## 12. Principes de franchissement

1. Aucun secret privé ne franchit la frontière de l'appareil vers le serveur.
2. Toute donnée reçue du serveur est non fiable jusqu'à validation.
3. Toute transition d'état est persistée avant exposition du résultat.
4. Toute identité distante doit être vérifiable selon une politique explicite.
5. Toute erreur cryptographique bloque l'opération concernée.
6. Aucun rôle administrateur ne reçoit implicitement les clés de déchiffrement.

## 13. Risques résiduels

Ces frontières ne résolvent pas : la compromission du système d'exploitation, la capture mémoire par un attaquant local, le remplacement du bundle JavaScript, la divulgation volontaire par un utilisateur, les fuites de métadonnées et les attaques de disponibilité.
