# Identités cryptographiques par appareil

**Issue :** [SPEC-017](https://github.com/opensya/unchat/issues/27)

## 1. Séparation des identités

Une identité métier identifie un utilisateur dans l'application. Une identité
cryptographique identifie un appareil et possède sa propre paire de clés. Une
Credential signée relie les deux sans les confondre :

```text
identité métier
    └── appareil A ── Credential A ── clé de signature A
    └── appareil B ── Credential B ── clé de signature B
```

La suppression ou la rotation d'un appareil ne doit pas réutiliser la clé
privée d'un autre appareil. `MlsIdentityStore` génère une paire indépendante
pour chaque appel à `create`.

## 2. Credential

Une Credential de production contient une version, une nature, l'identité
métier, l'identifiant d'appareil, la clé publique, une période de validité et
une signature. La signature porte sur les champs canoniques d'association.

Avant l'utilisation par le moteur MLS, le client vérifie :

- la forme et la version de la Credential ;
- la nature `production` — les Credentials de test sont refusées ;
- l'identité métier attendue ;
- la période `issuedAt` / `expiresAt` ;
- la signature avec la clé publique de la Credential.

Une signature valide prouve l'association cryptographique avec la clé qui a
signé. Elle ne constitue pas à elle seule une preuve de l'identité métier :
l'autorisation métier doit être fournie par l'application ou son service
d'identité, hors périmètre de cette issue.

## 3. Autorisation initiale

Le premier appareil créé localement est autorisé par le store comme identité
initiale. Pour une Credential externe, `authorize` vérifie d'abord la
Credential et l'identité métier attendue ; la décision d'autorisation doit
ensuite être encadrée par la politique métier de l'intégrateur.

La clé privée n'est jamais renvoyée par `MlsIdentityStore`. Les opérations qui
doivent signer passent par `store.sign(deviceId, data)`, ce qui évite d'ajouter
une copie de clé privée dans l'appelant.

## 4. Erreurs publiques

Les erreurs utilisent `MlsIdentityError` et des codes stables. Leurs messages
ne contiennent ni clé, ni signature, ni Credential complète, ni donnée secrète.
Les causes techniques éventuelles restent internes et ne doivent pas être
transmises au serveur ou aux journaux.

## 5. Limites

Le store actuel est local au processus et ne fournit pas la transparence
publique des identités, la révocation distribuée ou l'authentification métier.
La sérialisation d'une clé opaque et la persistance de l'identité feront
l'objet de contrats dédiés. Un adaptateur MLS devra fournir un Credential
validé et utiliser uniquement les opérations de signature autorisées.
