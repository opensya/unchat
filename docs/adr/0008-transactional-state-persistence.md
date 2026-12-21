# ADR-0008 — Persistance transactionnelle des états cryptographiques

- **Statut :** Accepté sous conditions
- **Date :** 2026-12-21
- **Issue :** [SPEC-016](https://github.com/opensya/unchat/issues/26)

## Contexte

Un état MLS et les secrets qui lui correspondent doivent progresser ensemble.
Une interruption ou une concurrence mal gérée peut sinon réutiliser un état,
un nonce ou un epoch déjà consommé.

## Décision

Le projet définit `TransactionalSnapshotStore` avec lecture et remplacement
conditionnel par révision. Les snapshots sont copiés défensivement, validés
avant écriture et refusés en cas de conflit, rollback ou corruption.

Le résultat cryptographique n'est exposé qu'après la persistance réussie du
snapshot correspondant. Les stockages concrets pourront fournir une
transaction, un verrou ou une écriture atomique, mais ils doivent conserver ce
contrat observable.

## Alternatives écartées

- Une simple écriture « dernier gagnant » : elle masque les courses et permet
  les rollbacks silencieux.
- Une transaction mémoire présentée comme durable : elle ne protège pas contre
  la perte du processus.
- La réutilisation automatique après interruption : elle peut réutiliser des
  secrets dont la consommation est incertaine.

## Conséquences

Les opérations MLS doivent conserver la révision attendue et traiter les
conflits explicitement. L'adaptateur mémoire sert uniquement aux tests. Une
future implémentation disque ou distante devra ajouter ses garanties de
durabilité et de verrouillage sans changer le port public.
