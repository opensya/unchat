# Autorisation et révocation des appareils

**Issue :** [SPEC-019](https://github.com/opensya/unchat/issues/29)

## 1. Preuves d'autorisation

Chaque appareil possède une Credential et une clé de signature distinctes.
L'autorisation d'un nouvel appareil nécessite deux preuves sur un même défi
éphémère :

```text
nouvel appareil
    └── signe le défi avec sa Credential
appareil déjà autorisé
    └── signe la même demande d'autorisation
```

La signature de la Credential prouve la possession de la clé du nouvel
appareil. La seconde signature prouve que l'autorisation vient d'un appareil
déjà enregistré pour la même identité métier. Un identifiant utilisateur seul
ne constitue pas une preuve.

Le défi contient un nonce aléatoire, un identifiant unique, les deux appareils,
l'identité métier et une durée courte. Il est supprimé après une autorisation
réussie et ne peut pas être traité concurremment deux fois.

## 2. Registre local

`DeviceAuthorizationService` conserve uniquement les références publiques et
les états `authorized` ou `revoked`. Une autorisation concurrente est protégée
par une réservation en mémoire du défi. Une Credential révoquée ne peut pas
être réautorisée.

Le premier appareil est enregistré par une opération explicite
`registerInitial`. Cette opération doit être encadrée par la politique
d'authentification de l'application.

## 3. Révocation cryptographique

La révocation suit cet ordre :

1. demander au port du moteur MLS une transition de retrait pour chaque groupe ;
2. vérifier que chaque transition retire bien le bon appareil et le bon groupe ;
3. invalider la clé privée locale de l'appareil ;
4. enregistrer l'état `revoked`.

Si la transition MLS échoue, l'état local reste `authorized` afin de ne pas
faire croire qu'un appareil est exclu alors que les membres du groupe peuvent
encore accepter ses messages. Après révocation effective, les signatures
locales sont refusées et les nouveaux messages doivent utiliser l'epoch issue
de la transition MLS.

## 4. Limites de confiance

Le service fait confiance au port d'identité pour valider les Credentials et au
port MLS pour produire un Commit de retrait correct. Il ne remplace pas un
registre serveur, la transparence des clés ou la coordination atomique entre
clients. En JavaScript, l'invalidation de la clé privée est best-effort : elle
supprime la référence détenue par le store, sans garantir l'effacement de
toutes les copies déjà réalisées par le runtime ou le moteur.
