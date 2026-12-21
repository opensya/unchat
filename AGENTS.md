# Instructions pour les agents IA

Ces règles s'appliquent à tout agent qui lit ou modifie ce dépôt.

## Avant toute modification

1. Lire l'issue, ses critères d'acceptation, ses dépendances et son périmètre.
2. Lire les ADR et les documents de `docs/` qui concernent la modification.
3. Vérifier l'état Git et préserver les changements existants qui ne sont pas
   liés à la tâche.
4. Identifier les hypothèses ; demander une décision humaine lorsqu'elles
   changent la sécurité, le protocole, l'API publique ou la licence.

## Contraintes obligatoires

- Répondre et documenter en français ; utiliser l'anglais pour les identifiants
  de code et les API.
- Respecter TypeScript strict, `oxlint`, `oxfmt`, les points-virgules, les
  guillemets doubles et les règles de formatage du projet.
- Ne jamais introduire de secret, de clé privée, de plaintext ou de token dans
  le code, les tests, les fixtures, les logs ou les sorties de diagnostic.
- Ne jamais ajouter de primitive cryptographique maison ni de replis silencieux
  sans décision documentée et revue humaine qualifiée.
- Ne pas exposer les types internes du moteur MLS dans l'API publique.
- Ne pas ajouter une dépendance de production sans appliquer la politique de
  `docs/security/dependency-policy.md`.
- Ne pas modifier `main` ou publier un package sans demande explicite.

## Validation attendue

Après une modification, exécuter les vérifications applicables et rapporter
leurs résultats. Pour un changement général, utiliser `pnpm run quality` ; pour
un changement de distribution, utiliser aussi `pnpm run package:verify` ; pour
un changement cryptographique ou de sécurité, ajouter les tests de sécurité et
indiquer les limites qui restent non couvertes.

Une revue IA ne remplace jamais la revue humaine qualifiée requise pour une
modification cryptographique critique avant production.
