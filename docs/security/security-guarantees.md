# Garanties de sécurité

**Statut :** spécification initiale  
**Issue :** [SPEC-001](https://github.com/opensya/unchat/issues/1)

## 1. Principes

Les garanties décrites ici sont conditionnelles. Elles supposent une implémentation conforme à MLS, une vérification correcte des identités, une protection raisonnable des appareils et une persistance sûre des états.

Le système doit échouer explicitement lorsqu'une vérification cryptographique, une transition d'état ou une preuve attendue échoue. Il ne doit pas basculer silencieusement vers une clé non vérifiée, un algorithme plus faible ou des données non chiffrées.

## 2. Garanties principales

### 2.1. Confidentialité

Les messages et fichiers doivent être chiffrés avant de quitter l'appareil. Un serveur ou un stockage compromis ne doit pas pouvoir les déchiffrer sans un secret d'appareil ou une clé d'archive autorisée.

Cette garantie ne couvre pas les données avant chiffrement, après déchiffrement, les métadonnées non chiffrées ni un appareil autorisé compromis.

### 2.2. Intégrité et authenticité

Le client doit vérifier l'authenticité et l'intégrité des messages, commits, Welcomes, enveloppes, archives et segments de fichiers avant de remettre les données à l'application.

Une donnée partiellement authentifiée, mal formée, provenant d'un groupe inattendu ou incompatible avec l'epoch local doit être rejetée.

### 2.3. Séparation des appareils

Chaque appareil possède ses propres clés privées et son état MLS. Une identité métier peut regrouper plusieurs appareils, mais elle ne remplace pas l'identité cryptographique de chacun.

L'ajout d'un appareil doit être autorisé et vérifiable. La révocation doit conduire à un changement cryptographique du groupe ; la seule révocation administrative ne protège pas les futurs messages.

### 2.4. Communications asynchrones

Un participant peut être ajouté à un groupe sans être connecté au même moment, lorsque son KeyPackage valide est disponible. Le Welcome et les changements MLS doivent être conservés et traités dans l'ordre approprié lors de la reconnexion.

L'absence de KeyPackage, une expiration ou une perte d'état doit produire une erreur explicite. Le client ne doit pas réutiliser silencieusement un KeyPackage consommé.

### 2.5. Forward Secrecy

La Forward Secrecy signifie qu'une compromission ultérieure ne doit pas permettre de déchiffrer automatiquement les messages passés protégés par des secrets qui ont été correctement renouvelés et supprimés.

Elle dépend de l'évolution des secrets MLS, de la suppression des anciens secrets et de l'absence de restauration d'un état ancien. Elle ne protège pas une archive dont la clé dédiée a été compromise.

### 2.6. Post-Compromise Security

La Post-Compromise Security signifie qu'après une compromission temporaire, des mises à jour cryptographiques valides peuvent rétablir progressivement la protection contre l'attaquant.

Elle dépend de la récupération du contrôle de l'appareil, de la révocation éventuelle, de mises à jour MLS valides et de la non-divulgation des nouveaux secrets. Elle ne rend pas confidentielles les données déjà observées pendant la compromission.

### 2.7. Protection contre le rejeu

Les messages, KeyPackages et transitions d'état doivent être associés à un contexte, un groupe et un état MLS appropriés. Les doublons et messages déjà consommés doivent être rejetés ou traités selon les règles du protocole.

La protection contre le rejeu n'empêche pas nécessairement un serveur de retarder ou de supprimer une donnée.

### 2.8. Cohérence des identités

Le client doit pouvoir vérifier l'association entre identité métier, appareil, Credential, clés publiques et KeyPackages. Une signature cryptographique valide n'est pas, à elle seule, une preuve de l'identité métier.

Une version revendiquant la détection de substitutions silencieuses doit fournir un mécanisme de transparence et de cohérence vérifiable. Un simple registre serveur ne constitue pas une telle garantie.

## 3. Fichiers et archives

Chaque fichier doit utiliser une clé indépendante. La clé et les métadonnées nécessaires sont protégées par une enveloppe chiffrée dans le groupe MLS. Les fichiers segmentés doivent authentifier l'ordre, l'identité du fichier, les métadonnées, les segments manquants et les troncatures.

Les archives utilisent des secrets distincts des secrets MLS actifs. Une clé d'archive compromise peut exposer les données qu'elle protège, sans impliquer automatiquement la compromission des conversations MLS.

## 4. Persistance et récupération

Une opération cryptographique ne doit pas exposer un résultat avant que l'état correspondant soit persisté de façon atomique et durable selon les garanties du stockage. Une interruption ne doit pas entraîner la réutilisation silencieuse d'un état consommé.

La récupération doit privilégier la création ou la réautorisation d'un appareil puis sa réintégration cryptographique. Un ancien état MLS actif ne doit pas être restauré naïvement, car cela peut réintroduire des clés, des nonces ou des epochs déjà utilisés.

Lorsqu'une room est fermée, ses états MLS temporaires non persistés doivent être
effacés via le port de protection du matériel secret. Cette réduction de durée
de vie est une garantie best-effort : elle ne couvre pas les copies déjà créées
par le moteur, le runtime ou le garbage collector.

## 5. Garanties non fournies

Le projet ne garantit pas :

- la confidentialité face à un appareil autorisé compromis ;
- la confidentialité après divulgation volontaire par un participant ;
- la sécurité d'un code JavaScript ou d'une dépendance compromis ;
- la disponibilité, la livraison ou l'ordre des messages par un serveur malveillant ;
- l'effacement physique de toutes les copies mémoire en JavaScript ;
- la confidentialité des métadonnées non chiffrées ;
- la résistance post-quantique de la suite initiale ;
- la récupération de données dont toutes les clés ont été perdues ;
- la conformité de l'application intégratrice à ses propres obligations métier.

## 6. Matrice synthétique

| Propriété                     | Garantie attendue                   | Condition principale                         |
| ----------------------------- | ----------------------------------- | -------------------------------------------- |
| Confidentialité du contenu    | Oui                                 | Appareils et code client non compromis       |
| Intégrité du contenu          | Oui                                 | Validation AEAD / MLS réussie                |
| Authenticité cryptographique  | Oui                                 | Credentials et état vérifiés                 |
| Forward Secrecy               | Oui, conditionnelle                 | Rotation, suppression et absence de rollback |
| Post-Compromise Security      | Oui, conditionnelle                 | Mise à jour MLS après reprise de contrôle    |
| Résistance au serveur curieux | Oui pour le contenu                 | Secrets conservés côté client                |
| Disponibilité                 | Non garantie                        | Le serveur peut supprimer ou retarder        |
| Transparence des clés         | À fournir selon le protocole retenu | Preuves et vérifications implémentées        |
| Résistance quantique          | Non dans la première version        | Évolution future à spécifier                 |

## 7. Critères de validation

- Chaque garantie possède une définition, des conditions et des limites.
- Les garanties ne sont pas formulées comme absolues.
- Les archives, la récupération et les métadonnées sont distinguées de MLS.
- La révocation implique une exclusion cryptographique.
- Les cas d'échec conduisent à un refus explicite.
- Les hypothèses et risques résiduels sont recensés.
