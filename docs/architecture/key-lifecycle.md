# Cycle de vie des clés et des états MLS

**Issue :** [SPEC-003](https://github.com/opensya/unchat/issues/3)

## 1. Identité cryptographique

Chaque appareil possède une identité cryptographique distincte de l'identité métier.

```text
Utilisateur
  -> Appareil
    -> Credential
      -> clé de signature
      -> clés HPKE / KeyPackages
      -> états MLS des groupes
```

Les clés privées sont générées localement et ne franchissent jamais la frontière de l'appareil vers le serveur.

## 2. KeyPackages

Un KeyPackage est généré par un appareil, publié sous sa forme publique et utilisé par un initiateur pour ajouter cet appareil hors ligne.

Cycle applicatif recommandé :

```text
available -> reserved -> consumed
available -> expired
available -> revoked
reserved  -> expired
```

Une réservation exposée à un demandeur ne doit pas être remise automatiquement à disposition après expiration. La consommation est irréversible par défaut.

Le KeyStore local conserve la partie privée jusqu'au traitement valide du Welcome correspondant. Après cette étape, les éléments devenus inutiles sont effacés selon les garanties réelles de l'environnement.

## 3. Création d'un groupe

1. Générer ou charger l'identité locale.
2. Générer un KeyPackage local.
3. Créer l'état initial du groupe.
4. Charger et vérifier les KeyPackages distants.
5. Générer le Commit et les Welcomes.
6. Persister le nouvel état après validation de la transition.
7. Distribuer les messages de contrôle.

## 4. Ajout d'un membre

L'ajout utilise un KeyPackage public et produit un Commit ainsi qu'un Welcome.

Le membre ajouté ne reçoit pas automatiquement les secrets des epochs précédents. L'accès à l'historique est un mécanisme séparé.

## 5. Retrait d'un membre

Le retrait doit produire une transition MLS qui exclut cryptographiquement le membre retiré. La suppression du membre dans un registre serveur n'est pas suffisante.

Après l'application du Commit, les nouveaux messages doivent utiliser de nouveaux secrets. Le test POC-007 devra vérifier qu'un membre retiré ne déchiffre plus les messages des epochs suivantes.

## 6. Renouvellement

Un membre peut produire un Update/Commit pour renouveler ses secrets sans modifier la composition du groupe. La nouvelle epoch ne devient active qu'après validation et persistance du nouvel état.

## 7. États persistés

Les états MLS doivent être traités comme des objets sensibles et versionnés :

- ne pas restaurer un état plus ancien sans détection ;
- ne pas réutiliser un état déjà consommé ;
- ne pas exposer l'état MLS au serveur ;
- vérifier l'identifiant du groupe et l'epoch ;
- écrire de manière atomique ;
- conserver uniquement les epochs nécessaires à la politique de rattrapage.

## 8. Commit en attente

Un Commit local est conservé en attente lorsque son acceptation dépend de la coordination serveur.

```mermaid
stateDiagram-v2
    [*] --> Ready
    Ready --> CommitPending: produire Commit
    CommitPending --> Ready: confirmer / adopter onAccept
    CommitPending --> Ready: rejeter / adopter onReject
    CommitPending --> CommitPending: échec de persistance
    Ready --> Disposed: fermer
    Disposed --> [*]
```

Si la persistance échoue, le Commit reste en attente et l'opération de confirmation peut être rejouée. Aucun message applicatif ne doit être exposé avec un état non persisté.

Lorsque la room est fermée avant la décision du serveur, `dispose()` efface les
états `onAccept` et `onReject` conservés en mémoire. Le snapshot déjà persisté
n'est pas supprimé par cette fermeture ; une nouvelle instance doit le restaurer
explicitement et vérifier sa compatibilité avant toute opération.

## 9. Effacement

Les valeurs consommées retournées par le moteur doivent être effacées dès que possible. Lorsqu'un Commit possède deux états candidats, les deux sont sensibles, y compris l'état qui ne sera finalement pas adopté. `dispose()` les remet tous les deux au `SecretMaterialPort` avant de libérer la room. Cette opération est un best-effort en JavaScript : le projet ne doit pas promettre l'effacement physique de toutes les copies mémoire.
