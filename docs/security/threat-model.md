# Modèle de menace

**Statut :** spécification initiale  
**Issue :** [SPEC-001](https://github.com/opensya/unchat/issues/1)
**Langue :** français

## 1. Objectif et périmètre

Ce document décrit les actifs à protéger, les acteurs, les frontières de confiance et les capacités des attaquants pour l'infrastructure de chiffrement de bout en bout Opensya.

Le périmètre couvre les deux bibliothèques prévues : `@unchatjs/client` et `@unchatjs/server`, ainsi que leurs adaptateurs de persistance, de cryptographie et de transport. Il ne couvre pas l'application métier qui les intègre, son authentification utilisateur, son interface, son serveur HTTP ou son système de stockage.

Le serveur est considéré comme potentiellement compromis ou malveillant. Il peut coordonner et distribuer des données publiques et chiffrées, mais ne doit pas disposer des secrets nécessaires au déchiffrement.

## 2. Actifs à protéger

| Actif                             | Exemple                                                | Confidentialité | Intégrité / authenticité |
| --------------------------------- | ------------------------------------------------------ | --------------: | -----------------------: |
| Clés privées d'appareil           | clés de signature et d'initiation                      |        critique |                 critique |
| Secrets MLS                       | secrets de groupe, secrets d'epoch                     |        critique |                 critique |
| État MLS                          | arbre, epoch, secrets dérivés, fenêtres de rejeu       |        critique |                 critique |
| Clés privées de KeyPackages       | clés correspondant aux KeyPackages publiés             |        critique |                 critique |
| Données applicatives              | messages, objets métier, fichiers en clair             |        critique |                 critique |
| Clés de fichiers et d'archives    | clés d'enveloppe et secrets d'archive                  |        critique |                 critique |
| Clés de récupération              | secrets permettant de restaurer des archives           |        critique |                 critique |
| Identités et Credentials          | associations utilisateur/appareil/clés                 |          élevée |                 critique |
| Données publiques de coordination | KeyPackages, commits, epochs, statuts                  |        variable |                 critique |
| Métadonnées                       | identifiants, ordre, taille, présence et disponibilité |        variable |                   élevée |
| Dépendances et artefacts          | moteur MLS, fournisseur crypto, bundle JavaScript      |          élevée |                 critique |

Les données publiques ne sont pas nécessairement secrètes, mais leur authenticité et leur cohérence peuvent être essentielles à la sécurité.

## 3. Acteurs et responsabilités

### 3.1. Appareil client

Un appareil autorisé génère et utilise ses propres clés privées et possède un état MLS indépendant. Il est responsable de la validation cryptographique, de la protection locale des secrets et de la persistance atomique de son état.

Un appareil compromis peut exposer les données auxquelles il a accès. Le protocole ne peut pas rendre fiable un appareil contrôlé par un attaquant.

### 3.2. Package client

Le package client exécute les opérations cryptographiques, gère les identités, les KeyPackages, les groupes MLS, les archives et la récupération. Il ne doit pas envoyer de secrets privés au serveur ni produire de repli silencieux vers un mode moins sûr.

### 3.3. Serveur et stockage serveur

Le serveur publie et distribue des informations publiques, des messages MLS et des enveloppes chiffrées. Il coordonne les epochs et les opérations concurrentes selon des contrats applicatifs.

Le serveur peut observer, retarder, supprimer, réordonner ou remplacer les données qu'il contrôle, sauf si un mécanisme client permet de détecter l'opération. Il ne reçoit pas les clés privées, secrets MLS ou données en clair.

### 3.4. Application intégratrice

Elle fournit l'authentification métier, l'autorisation, le transport, les adaptateurs de stockage et l'interface utilisateur. Elle doit préserver les invariants documentés par les packages.

### 3.5. Autorité d'identité

Elle associe une identité métier à des appareils et Credentials cryptographiques. Sa confiance doit être explicitement configurée. Une signature valide ne prouve pas à elle seule l'identité métier du signataire.

## 4. Frontières de confiance

```mermaid
flowchart LR
    A[Application intégratrice] --> C[Package client]
    C --> K[(Clés privées et état MLS local)]
    C --> S[Serveur / package serveur]
    S --> P[(Registres publics et messages chiffrés)]
    C --> V[Autorité de vérification]
    S -. peut être compromis .-> X[Attaquant]
    X -. interception / modification .-> S
```

Les frontières principales sont :

1. **Appareil / serveur :** les secrets de déchiffrement ne franchissent pas cette frontière.
2. **Noyau client / adaptateurs :** le noyau dépend de ports abstraits et ne dépend pas d'un stockage ou transport imposé.
3. **Identité métier / identité cryptographique :** l'association doit être vérifiable et ne doit pas être déduite d'un identifiant non authentifié.
4. **Communication MLS / archives :** les archives ont des secrets distincts des secrets MLS actifs.
5. **Code de confiance / dépendances :** les dépendances cryptographiques et le code livré doivent être évalués et contrôlés.

## 5. Capacités de l'attaquant

### 5.1. Attaquant réseau

L'attaquant peut observer, retarder, supprimer, dupliquer, réordonner ou modifier les communications. Il ne doit pas pouvoir produire un message accepté sans les secrets ou authentifications nécessaires.

### 5.2. Serveur compromis ou malveillant

Le serveur peut :

- publier un KeyPackage différent de celui demandé ;
- fournir des identités ou appareils incorrects ;
- réutiliser, exposer ou consommer abusivement des KeyPackages ;
- retarder, supprimer, dupliquer ou réordonner les messages ;
- rejeter ou réordonner des commits concurrents ;
- présenter des historiques différents à plusieurs appareils ;
- restaurer ou servir des données anciennes ;
- provoquer une indisponibilité.

Le client doit vérifier les signatures, les formats, les epochs, les associations d'identité, les preuves disponibles et les transitions MLS avant d'utiliser une donnée.

### 5.3. Base de données ou stockage compromis

La compromission du stockage serveur ne doit pas permettre de récupérer les clés privées, les secrets de groupes, les données en clair ou les clés de fichiers. Elle peut toutefois révéler des métadonnées publiques et chiffrées.

### 5.4. Appareil perdu ou volé

Un appareil perdu doit pouvoir être révoqué. La révocation doit invalider ses KeyPackages non consommés et conduire à une exclusion cryptographique des groupes concernés. La suppression d'un enregistrement serveur ne suffit pas.

### 5.5. Appareil autorisé compromis

Un attaquant contrôlant un appareil autorisé peut lire les données disponibles sur cet appareil, utiliser ses clés et agir au nom de son identité tant que la compromission n'est pas détectée et traitée. La révocation et le renouvellement MLS réduisent l'accès futur mais ne récupèrent pas les données déjà exposées.

### 5.6. Dépendance ou code JavaScript compromis

Une dépendance malveillante ou un code client remplacé peut observer les données avant chiffrement, les clés et les paramètres cryptographiques. Ce risque relève de la chaîne de distribution, de l'intégrité des dépendances et de l'environnement d'exécution.

## 6. Scénarios obligatoires

Les spécifications et tests ultérieurs doivent couvrir :

- rejeu et duplication de messages ;
- KeyPackage déjà consommé, réservé, expiré ou révoqué ;
- absence de KeyPackage disponible ;
- messages et commits reçus hors ordre ;
- concurrence sur un même epoch ;
- perte de synchronisation et restauration obsolète ;
- ajout et révocation d'appareils hors ligne ;
- substitution silencieuse d'une clé publique ;
- divergence d'historique entre participants ;
- compromission temporaire suivie d'un renouvellement ;
- corruption ou interruption pendant la persistance ;
- archives ou clés de récupération compromises.

## 7. Hypothèses de sécurité

- Les primitives et le moteur MLS utilisés sont conformes à leurs spécifications et ne sont pas compromis.
- Le générateur aléatoire du fournisseur est cryptographiquement sûr.
- Le code client livré à l'appareil est celui qui a été vérifié et publié.
- Les clés privées restent protégées par l'environnement local selon les capacités de celui-ci.
- L'application fournit une politique d'authentification et d'autorisation adaptée.
- Les participants vérifient les identités selon le mécanisme retenu.

Toute hypothèse non vérifiable doit être présentée comme un risque résiduel, et non comme une garantie.

## 8. Hors périmètre

Sont hors périmètre : la sécurité physique des appareils, la sécurité du système d'exploitation, la disponibilité du serveur, la modération, l'authentification métier, la sécurité de l'interface utilisateur et l'audit indépendant du code.

## 9. Questions ouvertes

- Quel protocole de transparence des clés sera retenu ?
- Quel mécanisme d'autorisation d'un nouvel appareil sera standardisé ?
- Quelles limites de stockage et de rattrapage seront imposées ?
- Quelle politique de vérification manuelle ou automatique des identités sera exposée ?
- Quelles validations complémentaires du moteur `ts-mls` et du fournisseur
  cryptographique sont nécessaires avant une utilisation en production ?
