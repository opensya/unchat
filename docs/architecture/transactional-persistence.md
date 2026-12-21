# Persistance transactionnelle des états cryptographiques

**Issue :** [SPEC-016](https://github.com/opensya/unchat/issues/26)

## 1. Contrat

`TransactionalSnapshotStore` expose deux opérations :

- `read(key)` retourne une copie défensive du snapshot courant ou `undefined`
  si l'état est absent ;
- `replace(key, expectedRevision, snapshot)` remplace l'état uniquement si la
  révision attendue correspond à la révision courante.

Une création utilise `expectedRevision: undefined`. Une mise à jour doit
fournir la révision lue et proposer exactement la révision suivante. Le
stockage doit refuser les révisions obsolètes, les rollbacks et les snapshots
qui ne respectent pas le format.

## 2. Ordre d'une transition cryptographique

Une opération qui produit un Commit, un message ou un nouvel état suit cet
ordre :

```text
état courant
    ↓ lecture + vérification de la révision
opération cryptographique
    ↓ état candidat et résultat à exposer
replace conditionnel du snapshot
    ├── échec : aucun résultat exposé, état courant conservé
    └── succès : résultat exposable et nouvelle révision adoptée
```

Le helper `persistBeforeExpose` encode l'ordre minimal : il ne retourne le
résultat qu'après la réussite de `replace`. Une application doit également
éviter de publier le message ou le Commit avant la résolution de cette
Promise.

## 3. Atomicité et interruption

L'adaptateur doit valider toutes les préconditions avant de remplacer l'entrée.
Une interruption avant la publication ne doit laisser ni une demi-écriture,
ni une révision avancée. Le caller peut reprendre en relisant le snapshot
courant ; il ne doit jamais réutiliser un nonce, une clé ou un epoch dont la
consommation est incertaine.

Le port mémoire fourni dans les tests vérifie ces règles et simule une
interruption avant commit. Il n'est pas un stockage de production : il ne
survit pas au processus et son checksum détecte seulement les corruptions
accidentelles de la valeur en mémoire.

## 4. Corruption et absence

Un état absent est un résultat explicite qui doit déclencher une initialisation
ou une récupération contrôlée, jamais une reprise silencieuse d'un état par
défaut. Un snapshot corrompu est rejeté avant d'être transmis au moteur MLS.
Les erreurs de conflit, corruption et interruption ont des codes distincts et
ne contiennent aucune donnée secrète.

## 5. Limites

Le contrat ne fournit pas de durabilité disque, de verrou distribué, de
journal WAL, de réplication ou de protection contre la compromission de la
machine. Un adaptateur de production devra implémenter ces garanties selon le
stockage choisi, tout en conservant la comparaison de révision et l'ordre
persister-avant-exposer.
