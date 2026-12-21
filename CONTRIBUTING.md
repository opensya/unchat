# Contribuer à Unchat

Merci de contribuer à Unchat. Le projet fournit une infrastructure de
chiffrement de bout en bout fondée sur MLS : toute contribution doit donc
privilégier la vérifiabilité, la simplicité et le refus explicite des erreurs.

## Avant de commencer

1. Lire l'issue concernée et vérifier son périmètre.
2. Rechercher les règles existantes dans `AGENTS.md`, `docs/`, les ADR et les
   règles de dépendances.
3. Signaler toute ambiguïté avant d'implémenter une décision d'architecture ou
   de sécurité.
4. Ne jamais publier une vulnérabilité dans une issue publique ; suivre
   `SECURITY.md`.

## Organisation Git

- `main` contient les changements validés et publiables.
- `develop` sert à l'intégration lorsqu'il est utilisé pour une itération.
- Les branches de travail partent de la branche cible et suivent un préfixe
  explicite : `feat/`, `fix/`, `docs/`, `security/`, `test/` ou `chore/`.
- Une branche ne doit traiter qu'une issue ou une correction cohérente.
- Les branches protégées ne reçoivent pas de push direct : toute modification
  passe par une pull request et les vérifications CI.

## Commits

Les messages suivent la forme Conventional Commits :

```text
type(scope): description courte
```

Types autorisés : `feat`, `fix`, `docs`, `security`, `test`, `refactor`,
`build`, `ci` et `chore`. La description doit être précise, ne pas contenir de
secret et expliquer l'intention du changement. Les commits doivent rester
atomiques et ne pas mélanger une refactorisation sans rapport avec la demande.

## Pull requests

Chaque pull request doit :

- référencer l'issue concernée et indiquer les livrables réalisés ;
- expliquer les choix importants et les risques résiduels ;
- fournir ou mettre à jour les tests applicables ;
- passer `pnpm run quality` et les tests pertinents ;
- mettre à jour la documentation, les ADR et les Changesets si nécessaire ;
- signaler explicitement toute modification de protocole, d'état persistant,
  de suite cryptographique ou de surface publique.

Une pull request qui modifie la cryptographie, l'adaptateur MLS, la gestion des
clés, l'authentification, la persistance d'état ou les garanties de sécurité
doit recevoir une revue humaine qualifiée avant toute mise en production. Une
revue d'agent IA ne remplace pas cette revue.

## ADR et décisions d'architecture

Une décision qui modifie une frontière de package, un protocole, une suite
cryptographique, un moteur MLS, un format persistant, une garantie de sécurité
ou une cible de runtime doit être proposée dans une ADR. Une ADR doit expliquer
le contexte, les options étudiées, la décision, ses conséquences, les risques,
les conditions de validation et les références.

Une ADR acceptée n'est pas réécrite pour effacer son historique. Si la décision
évolue, créer une nouvelle ADR qui référence la précédente, mettre à jour son
statut et relier les issues ou pull requests concernées. Une modification
cryptographique ou de sécurité requiert l'approbation humaine qualifiée prévue
par `SECURITY.md`.

## Règles de code

- TypeScript strict obligatoire ; éviter `any` et les assertions non justifiées.
- Identifiants, noms de fichiers de code et API en anglais.
- Documentation et commentaires destinés au projet en français.
- Guillemets doubles, points-virgules obligatoires, deux espaces et au plus une
  ligne vide successive.
- `oxlint` et `oxfmt` sont les outils officiels ; ESLint et Prettier ne sont pas
  utilisés.
- Aucun secret, plaintext, clé privée ou token dans les logs, fixtures ou
  messages d'erreur publics.
- Aucune primitive cryptographique maison sans justification documentée et
  revue dédiée.

Les règles détaillées sont dans
[`docs/development/conventions.md`](docs/development/conventions.md) et
[`docs/architecture/dependency-rules.md`](docs/architecture/dependency-rules.md).

## Dépendances et licence

Toute nouvelle dépendance de production doit être justifiée dans la pull
request selon `docs/security/dependency-policy.md`. La contribution au dépôt
est distribuée sous Apache License 2.0 ; les licences des dépendances tierces
restent applicables.

## Clôture d'une issue

Une issue peut être clôturée lorsque ses critères d'acceptation sont vérifiés,
que ses livrables sont présents, que la CI est verte et que les risques ou
limitations connus sont documentés. Une issue partiellement traitée reste
ouverte ou reçoit une issue de suivi explicitement liée.
