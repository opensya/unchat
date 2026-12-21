# Conventions de développement

**Statut :** accepté  
**Issue :** [SPEC-011](https://github.com/opensya/unchat/issues/11)

## Langue et nommage

La documentation, les ADR, les commentaires importants, les messages d'erreur
destinés aux intégrateurs et les échanges de contribution sont en français.
Les identifiants TypeScript, noms de packages, noms de fichiers de code et API
publiques sont en anglais. Les noms de protocoles, standards et algorithmes
conservent leur forme officielle.

## TypeScript

Le mode strict est obligatoire pour tous les packages. Une valeur inconnue est
validée ou typée explicitement avant utilisation ; `any`, les assertions non
nulles et les casts doivent rester exceptionnels et justifiés localement.
Les types exposés par un moteur MLS ou une dépendance ne doivent pas devenir
des contrats publics par transitivité.

## Formatage et qualité

Les chaînes utilisent des guillemets doubles, les points-virgules sont
obligatoires, l'indentation est de deux espaces et les fins de ligne sont LF.
Les virgules finales sont utilisées dans les structures multi-lignes. Il ne
peut pas y avoir plus d'une ligne vide successive ni d'espace en fin de ligne.

La chaîne officielle est :

- `oxlint` pour l'analyse statique ;
- `oxfmt` pour le formatage ;
- TypeScript pour le typage ;
- Vitest pour les tests.

ESLint, `typescript-eslint` et Prettier ne sont pas utilisés dans ce projet.
Les commandes racine sont documentées dans le `package.json` et la CI exécute
`pnpm run quality`.

## Sécurité du code

- Les erreurs cryptographiques, les transitions d'état invalides et les
  incompatibilités de suite doivent échouer explicitement.
- Aucun fallback silencieux vers une clé, un algorithme, un état ou des données
  non vérifiés n'est autorisé.
- Les primitives cryptographiques proviennent d'implémentations reconnues ; une
  primitive maison exige une justification, un ADR, des tests et une revue
  humaine spécialisée.
- Les secrets, clés privées, plaintexts, tokens et Credentials ne sont jamais
  écrits dans les logs ou les erreurs publiques.
- Les journaux utilisent l'interface structurée `Logger` et des données
  nettoyées.
- Les données sont validées à la frontière avant d'entrer dans le cœur métier.

## Architecture

Les règles de dépendances et les frontières entre `@unchatjs/shared`,
`@unchatjs/client` et `@unchatjs/server` sont obligatoires. Les ports
d'infrastructure sont injectés. Le moteur MLS reste derrière un adaptateur,
et le serveur ne détient ni clé privée ni logique de déchiffrement.

Toute évolution du protocole, des garanties de sécurité, du format persistant,
de la suite cryptographique ou des frontières de packages doit mettre à jour
les ADR et les documents concernés.

## Exceptions

Une exception doit être minimale, commentée dans la pull request, limitée dans
le temps et associée à une issue de suppression. Elle ne peut jamais autoriser
la journalisation d'un secret, un fallback cryptographique silencieux ou le
transfert d'une clé privée vers le serveur.
