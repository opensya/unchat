# Politique de sécurité

## Signaler une vulnérabilité

N'utilisez pas une issue publique, une pull request publique ou un canal public
pour signaler une vulnérabilité non corrigée.

Utilisez en priorité le signalement privé de vulnérabilité GitHub :

<https://github.com/opensya/unchat/security/advisories/new>

Si ce mécanisme n'est pas disponible, contactez un mainteneur par un canal
privé via l'organisation GitHub `opensya` et demandez explicitement un échange
confidentiel. Ne transmettez pas de secret réel, de clé privée ou de donnée
personnelle dans le premier message.

## Informations à fournir

Le signalement doit contenir, lorsque cela est possible :

- une description claire de l'impact et des garanties atteintes ;
- les versions, packages, runtimes et configurations concernés ;
- les étapes minimales de reproduction ou un test isolé non destructif ;
- la présence éventuelle de données exposées, de secrets ou d'exploitation
  observée ;
- une proposition de correction ou de mesure de réduction du risque ;
- un moyen de contact privé pour les échanges de suivi.

Les preuves doivent être minimales. N'exfiltrez pas de données et ne testez pas
un système que vous n'êtes pas autorisé à tester.

## Traitement d'un signalement

Les mainteneurs :

1. accusent réception par un canal privé ;
2. qualifient la portée, la sévérité, les versions affectées et la possibilité
   d'exploitation ;
3. reproduisent le problème dans un environnement contrôlé ;
4. définissent un plan de correction, de mitigation et de publication ;
5. ajoutent des tests de non-régression adaptés ;
6. font relire les changements cryptographiques par une personne humaine
   qualifiée ;
7. publient un avis de sécurité et les crédits au chercheur avec son accord,
   lorsque la correction est disponible.

Le délai de réponse dépend de la gravité et de la reproductibilité. Une
absence de réponse immédiate ne signifie pas qu'un signalement est ignoré.

## Sévérité indicative

- **Critique** : exposition de clés, contournement de l'authentification,
  déchiffrement non autorisé ou compromission de plusieurs groupes.
- **Élevée** : perte d'intégrité, fuite de plaintext ou réutilisation de secrets
  dans un scénario réaliste.
- **Moyenne** : impact limité à une configuration ou à une disponibilité sans
  exposition de contenu.
- **Faible** : faiblesse défensive sans exploitation démontrée.

Cette classification est indicative ; l'impact réel et les conditions
d'exploitation prévalent.

## Règles de sécurité du projet

- Les échecs cryptographiques et les transitions d'état invalides doivent être
  explicites ; aucun algorithme ou mode dégradé ne doit être choisi en silence.
- Les clés privées, plaintexts, tokens, Credentials et secrets de stockage ne
  doivent jamais être journalisés.
- Le moteur MLS reste derrière son adaptateur et ses types ne deviennent pas
  un contrat public par accident.
- Toute modification de cryptographie, de gestion des clés, d'identité ou de
  persistance d'état nécessite une revue humaine qualifiée avant production.
- Les garanties et limites sont documentées dans `docs/security/` et les ADR.

## Portée et limites

Cette politique couvre le dépôt et les packages `@unchatjs/*`. Elle ne promet
pas la sécurité d'une application intégratrice, d'un appareil compromis, d'une
dépendance compromise ou d'un transport externe. Les garanties du produit sont
décrites dans
[`docs/security/security-guarantees.md`](docs/security/security-guarantees.md).
