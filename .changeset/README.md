# Changesets

Chaque modification du comportement publié d'un package doit être accompagnée
d'un changeset. Créer un changeset avec :

```bash
pnpm changeset
```

Le fichier généré indique les packages concernés et le niveau SemVer attendu :

- `patch` : correction rétrocompatible ;
- `minor` : nouvelle fonctionnalité rétrocompatible ;
- `major` : rupture de compatibilité.

Les changements internes, la documentation et la CI ne nécessitent pas de
changeset lorsqu'ils ne modifient pas le contenu publié.
