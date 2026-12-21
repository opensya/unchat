# Politique d'évaluation des dépendances

**Statut :** accepté  
**Issue :** [SPEC-011](https://github.com/opensya/unchat/issues/11)

## Objectif

Chaque dépendance augmente la surface d'attaque, le coût de maintenance et le
risque de rupture de compatibilité. Une dépendance est donc un choix explicite,
traçable et réversible, jamais une simple commodité locale.

## Évaluation avant ajout

Toute dépendance de production doit être justifiée dans la pull request avec :

1. le package consommateur et la fonctionnalité nécessaire ;
2. le dépôt source, l'éditeur, la provenance du paquet et la chaîne de
   publication ;
3. la licence et sa compatibilité avec Apache-2.0 ;
4. l'activité du projet, sa politique de sécurité, ses mainteneurs et sa
   stratégie de publication ;
5. les vulnérabilités connues, la fréquence des mises à jour et le plan de
   remplacement ;
6. l'impact sur Node.js, les navigateurs, la taille distribuée et la surface
   cryptographique ;
7. les permissions demandées et les données auxquelles la dépendance accède.

Les dépendances de développement doivent être séparées des dépendances de
production. Une dépendance transitive importante doit être évaluée lorsque son
code s'exécute dans le package publié.

## Règles de provenance

- Le registre, le nom et la version doivent être déclarés dans le manifeste et
  verrouillés dans `pnpm-lock.yaml`.
- Les paquets doivent provenir d'une source officielle ou d'une source dont la
  chaîne de provenance est documentée.
- Les archives, forks ou dépendances installées depuis une URL exigent une
  justification et une revue renforcée.
- Une dépendance ne doit pas être remplacée par un paquet homonyme ou non
  maintenu sans vérification de provenance.
- Le moteur MLS utilisé par le client reste encapsulé derrière son adaptateur.

## Licences

La licence du projet est Apache-2.0. La licence de chaque dépendance directe et
les obligations de redistribution doivent être vérifiées avant fusion. Une
licence copyleft, une licence non identifiée ou une licence incompatible doit
être bloquée jusqu'à validation juridique et mainteneur.

Les notices et textes de licence requis par les dépendances distribuées doivent
être conservés dans les artefacts publiés. La licence Apache-2.0 du projet ne
remplace jamais celle d'un tiers.

## Audits et suivi

Avant fusion et lors des mises à jour importantes :

- inspecter le graphe avec le gestionnaire de paquets et la lockfile ;
- exécuter `pnpm audit --prod` lorsque le registre est disponible ;
- vérifier les advisories du moteur MLS et des primitives cryptographiques ;
- contrôler les changements de licence, de mainteneur et de provenance ;
- documenter toute vulnérabilité acceptée, sa justification et son échéance.

Une vulnérabilité critique ou élevée dans une dépendance exécutée en
production bloque la publication tant qu'une mise à jour, une mitigation ou une
exception formellement approuvée n'est pas documentée.

## Exceptions et retrait

Une exception doit préciser le risque, la version concernée, la durée, la
mesure compensatoire, le responsable et l'issue de retrait. Elle doit être
approuvée par un mainteneur et, lorsqu'elle touche la cryptographie, par une
personne humaine qualifiée.

Une dépendance est retirée lorsqu'elle n'est plus nécessaire, n'est plus
maintenue, présente un risque non maîtrisable, ou peut être remplacée par une
API standard plus petite et mieux vérifiable.
