# Stratégie de tests

**Statut :** proposé  
**Issue :** SPEC-008  
**Dernière mise à jour :** 2026-12-21

## 1. Objectif

L'infrastructure de tests utilise Vitest et sépare les tests par intention.
Chaque catégorie doit pouvoir être exécutée isolément, produire un code de
sortie fiable et indiquer explicitement lorsqu'elle n'est pas encore
implémentée.

La couverture de cette issue porte sur l'infrastructure et les conventions.
Elle ne constitue pas un audit cryptographique ni une validation complète de
MLS.

## 2. Organisation

```text
tests/
├── unit/             Tests d'une unité isolée
├── integration/      Tests entre plusieurs composants
├── conformance/      Tests des formats et invariants attendus
├── interop/          Tests entre moteurs ou implémentations MLS
├── security/         Tests de propriétés et de rejets de sécurité
├── multi-runtime/    Tests exécutés sur plusieurs runtimes
├── browser/          Tests Vitest dans un vrai navigateur
├── fixtures/         Vecteurs binaires et états reproductibles
└── helpers/          Générateurs et utilitaires réservés aux tests
```

Les tests unitaires sont exécutés par `vitest.config.ts` dans Node.js. Les
tests navigateur utilisent `vitest.browser.config.ts` et le provider
Playwright Chromium.

## 3. Commandes

| Commande                  | Usage                              |
| ------------------------- | ---------------------------------- |
| `pnpm test`               | Suite Vitest Node.js du dépôt      |
| `pnpm test:unit`          | Tests unitaires                    |
| `pnpm test:integration`   | Tests d'intégration                |
| `pnpm test:conformance`   | Tests de conformité                |
| `pnpm test:interop`       | Tests d'interopérabilité           |
| `pnpm test:security`      | Tests de sécurité                  |
| `pnpm test:multi-runtime` | Tests multi-runtime                |
| `pnpm test:browser`       | Tests dans Chromium via Playwright |
| `pnpm test:coverage`      | Suite Node.js avec couverture V8   |

Les commandes ciblées des catégories sans test échouent avec le message
`[NON IMPLÉMENTÉE]`. Une catégorie vide ne peut donc pas être interprétée
comme une catégorie validée.

## 4. Fixtures et déterminisme

Les fixtures binaires et les états MLS de test sont versionnés dans
`tests/fixtures/`. Chaque fixture doit documenter son format, son origine et
son objectif.

Les générateurs déterministes sont autorisés uniquement dans
`tests/helpers/`. Ils servent à reproduire un scénario, jamais à produire une
clé, un nonce ou une valeur secrète de production.

Le générateur initial est
[`deterministicBytes`](../../tests/helpers/deterministic-bytes.ts). Il doit
être utilisé avec une seed explicite et testée.

## 5. Scénarios à prévoir

### Tests asynchrones

Les opérations cryptographiques et de persistance doivent être testées avec
`async`/`await`. Une promesse non traitée doit faire échouer le lint et le test
doit attendre explicitement le résultat attendu.

### Concurrence

Les tests doivent couvrir les opérations concurrentes suivantes :

- deux lectures simultanées d'un même état ;
- réservation concurrente d'un KeyPackage ;
- deux commits concurrents ;
- réception de messages dans un ordre différent ;
- restauration pendant une opération d'écriture.

Les tests de concurrence doivent utiliser des barrières ou des promesses
contrôlées, et non des temporisations arbitraires.

### Défaillances de persistance

Les adaptateurs de test doivent pouvoir simuler :

- une lecture absente ;
- une écriture interrompue ;
- une corruption de snapshot ;
- un conflit de version ;
- une reprise après interruption.

Chaque défaillance doit vérifier le code d'erreur, l'absence de fuite de secret
et l'absence de transition d'état partielle.

### Nettoyage à la fermeture d'une room

Les tests MLS doivent créer un Commit local en attente, injecter un
`SecretMaterialPort` observable, puis appeler `dispose()`. Ils vérifient que :

- les buffers `onAccept` et `onReject` ont tous deux été remis au port ;
- leur contenu possédé a été effacé après l'appel ;
- la room passe à l'état `disposed` et refuse les opérations suivantes ;
- le snapshot déjà persisté reste inchangé, sauf si sa suppression est testée
  par une opération de stockage dédiée.

### Vecteurs binaires

Les conversions hexadécimal, base64 et `Uint8Array` doivent être testées avec
des vecteurs fixes, y compris les entrées vides, les octets nuls, les grandes
valeurs et les données invalides.

## 6. Tests navigateur réel

Le fichier `vitest.browser.config.ts` utilise Chromium via Playwright. Le
premier test vérifie la disponibilité de Web Crypto dans le navigateur.

Sur une machine neuve, installer le navigateur avant l'exécution :

```bash
pnpm exec playwright install chromium
pnpm test:browser
```

Le test navigateur doit rester séparé de la suite Node.js afin qu'une absence
locale de Chromium ne masque pas les résultats des tests unitaires.

## 7. Couverture

`pnpm test:coverage` utilise le provider V8 et écrit les rapports dans
`coverage/`. Les fichiers générés sont exclus du dépôt.

Les seuils de couverture seront introduits lorsque le client et le serveur
auront une surface de code suffisamment stable. Avant cela, la priorité est la
couverture des transitions MLS, des erreurs et des frontières de sécurité, pas
un pourcentage artificiel.

## 8. Règles de fiabilité

- Un test échoué retourne un code non nul.
- Un test non trouvé dans une catégorie ciblée retourne un code non nul.
- Les tests ne dépendent pas de l'heure, de `Math.random` ou d'un réseau
  externe.
- Les secrets et messages en clair ne sont jamais affichés dans les rapports.
- Les tests d'interopérabilité indiquent explicitement le moteur et la version
  utilisés.
- Les tests multi-runtime indiquent le runtime et sa version.

## 9. Limites de SPEC-008

Cette infrastructure ne fournit pas encore :

- la suite complète de tests MLS ;
- les vecteurs RFC 9420 exhaustifs ;
- les tests d'interopérabilité avec OpenMLS ou mls-rs ;
- l'exécution CI sur toutes les versions de navigateur ;
- un audit de sécurité ou une preuve cryptographique.
