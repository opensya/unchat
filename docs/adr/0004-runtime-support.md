# ADR-0004 — Cibles de runtime et stratégie de support

- **Statut :** accepté
- **Date :** 2026-12-21
- **Issue :** [SPEC-006](https://github.com/opensya/unchat/issues/6)
- **Décideurs :** Opensya

## Contexte

Unchat doit pouvoir être intégré dans une application Node.js ou navigateur,
sans imposer au package client des APIs propres à un seul environnement. Le
package serveur a des besoins différents du client, et le package shared doit
rester portable.

La compatibilité ne peut pas être déduite de la seule compilation TypeScript :
les opérations MLS, l'aléa, la persistance, la sérialisation et les APIs
cryptographiques doivent être validés dans chaque runtime cible.

## Décision

1. Node.js est la première cible de validation pour le client et le serveur.
2. Les navigateurs modernes et les Web Workers sont des cibles directes du
   client.
3. `@opensya/unchat-shared` reste indépendant des APIs Node.js et navigateur.
4. Les APIs variables selon le runtime sont fournies par injection de ports ou
   par des adaptateurs dédiés.
5. Le statut supporté est attribué uniquement après validation des scénarios
   MLS critiques et de la restauration d'état.
6. Bun, Deno, Electron, les runtimes Workers et React Native sont étudiés, mais
   ne sont pas des cibles de support initial tant que leurs contraintes n'ont
   pas été vérifiées.

## Conséquences

### Positives

- Le cœur client reste portable entre Node.js, navigateur et worker.
- Le serveur ne reçoit aucune dépendance cryptographique inutile.
- Les limites de support sont explicites pour les intégrateurs.
- Les scripts de probe fournissent une preuve reproductible par runtime.

### Négatives

- Il faut maintenir plusieurs jobs de test et plusieurs versions de runtime.
- Les adaptateurs de stockage et de transport doivent être fournis par
  l'intégration.
- Certaines optimisations spécifiques à Node.js ne peuvent pas être placées
  dans le cœur partagé.

## Alternatives écartées

### Supporter uniquement Node.js

Écarté : le client doit pouvoir fonctionner dans les navigateurs et les
applications web sans serveur de déchiffrement.

### Utiliser les APIs Node.js directement dans le client

Écarté : cela empêcherait une distribution navigateur fiable et rendrait les
frontières de runtime difficiles à vérifier.

### Déclarer tous les runtimes compatibles par défaut

Écarté : une compilation réussie ne vérifie pas les primitives cryptographiques,
la persistance ou les comportements réels du moteur MLS.

## Vérification

La matrice détaillée et les critères de validation sont maintenus dans
[`runtime-matrix.md`](../compatibility/runtime-matrix.md). Les probes
reproductibles sont maintenus dans
[`experiments/runtime-compatibility/`](../../experiments/runtime-compatibility/).
