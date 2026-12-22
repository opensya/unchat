# Politique de gestion du matériel de clé

**Issue :** [SPEC-015](https://github.com/opensya/unchat/issues/25)

## 1. Objectif

Cette politique encadre la génération, l'utilisation, la conservation, la
consommation et l'effacement des clés privées, nonces, secrets dérivés et
buffers temporaires du client. Elle s'applique aux adaptateurs MLS et aux
fournisseurs cryptographiques, quel que soit le moteur utilisé.

Le serveur ne reçoit jamais de matériel secret. Les structures publiques et
les messages chiffrés peuvent franchir la frontière client/serveur, mais les
clés privées, secrets d'epoch, plaintexts et tokens en sont exclus.

## 2. Génération

- Toute génération d'octets cryptographiques passe par `SecureRandomPort`.
- Une implémentation de production doit utiliser une source fournie par le
  runtime, comme `crypto.getRandomValues` ou l'équivalent natif du runtime.
- `Math.random`, les seeds déterministes et les générateurs de test sont
  interdits dans le code de production.
- Les tests peuvent injecter un port contrôlé, mais cette injection reste
  confinée aux tests et aux fixtures.

## 3. Conservation et utilisation

- Les clés privées sont conservées uniquement dans le package client et dans
  le stockage local protégé prévu par l'application.
- Un KeyPackage privé reste disponible jusqu'au traitement valide du Welcome
  correspondant, puis il est consommé et effacé dès que possible.
- Les secrets consommés, nonces temporaires et résultats intermédiaires sont
  effacés après leur dernière utilisation logique.
- Les clés Web Crypto doivent être non exportables lorsque le runtime et le
  moteur le permettent. Une clé exportable doit être considérée comme une
  copie sensible supplémentaire et suivre le même cycle d'effacement.
- Une copie d'octets créée par un moteur, un encodeur, une Promise ou le
  runtime doit être traitée comme une nouvelle valeur sensible. Le port ne
  peut effacer que le buffer qui lui est remis.

## 4. Protection et effacement

`SecretMaterialPort` fournit l'effacement best-effort et les opérations qui
garantissent un nettoyage dans un bloc `finally`. `SecretBuffer` permet de
consommer un buffer une seule fois : après `consume`, `consumeAsync` ou
`dispose`, toute utilisation ultérieure est refusée.

L'effacement consiste à remplir le buffer possédé de zéros. Il réduit la durée
de vie exploitable du secret, mais ne constitue pas une garantie physique :
JavaScript peut avoir créé des copies invisibles dans le moteur JS, le JIT,
les traces de débogage ou des structures natives.

Une room MLS doit effacer dans `dispose()` tous les états candidats d'un Commit
encore en mémoire, y compris l'état qui aurait été choisi si la coordination
avait abouti autrement. La fermeture de la room ne doit pas supprimer le
snapshot persistant : cette destruction nécessite une opération de stockage
distincte et explicitement autorisée.

## 5. Non-exposition

Les règles suivantes sont obligatoires :

- aucune clé, valeur secrète, plaintext ou token dans les journaux ;
- aucune valeur secrète dans le message public d'une erreur ou dans sa
  sérialisation ;
- aucun secret dans un snapshot, une fixture, un rapport de test ou une sortie
  de diagnostic ;
- aucun secret dans les paramètres d'URL, les métriques ou les événements de
  télémétrie ;
- les tests de sécurité vérifient l'absence de contenu sensible, pas seulement
  le succès de l'opération cryptographique.

Les erreurs peuvent conserver une cause interne pour le diagnostic local,
mais cette cause ne doit pas être exposée par l'API publique ni envoyée au
serveur.

## 6. Limites et revue

Cette politique ne promet pas la résistance à un appareil compromis, à une
application cliente malveillante ou à une inspection mémoire native. Elle
impose une minimisation des copies et une consommation explicite, qui doivent
être vérifiées lors de l'intégration de chaque moteur MLS.

Toute nouvelle API qui retourne un secret doit documenter son propriétaire,
la durée d'utilisation, la règle de consommation et la possibilité de copie.
