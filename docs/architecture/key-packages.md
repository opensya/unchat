# Cycle de vie sécurisé des KeyPackages

**Issue :** [SPEC-018](https://github.com/opensya/unchat/issues/28)

## 1. Contrat

`@unchatjs/shared` définit le contrat portable du KeyPackage et cinq états
applicatifs :

```text
available -> reserved -> consumed
available -> expired
reserved  -> expired
available -> revoked
reserved  -> revoked
```

La transition `consumed`, `expired` ou `revoked` est terminale. Un package
consommé ou expiré ne peut jamais redevenir disponible.

## 2. Données publiques

`PublicKeyPackage` peut être publié auprès du serveur ou transmis à un
initiateur hors ligne. Il contient seulement :

- la version du contrat et un identifiant opaque de package ;
- la suite MLS autorisée `MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519` ;
- la Credential déjà vérifiée par le client ;
- les octets du KeyPackage public ;
- les dates de création et d'expiration ;
- l'état applicatif lorsqu'il est retourné par le service local.

La publication ne contient jamais la clé privée HPKE, la clé privée de
signature ni la représentation privée du KeyPackage.

## 3. Génération et validation

`MlsKeyPackageService` reçoit un `MlsKeyPackageProvider` fourni par
l'adaptateur du moteur MLS. Avant de rendre le package disponible, il :

1. vérifie la Credential avec le service d'identité ;
2. demande la génération au moteur avec la suite autorisée ;
3. vérifie la correspondance entre parties publique et privée ;
4. conserve la partie privée dans un `SecretBuffer` local.

La validation est répétée avant une création ou une restauration. Le contrôle
doit inclure les vérifications propres au moteur, notamment la signature de la
feuille et la correspondance des clés HPKE comme dans `v0`.

## 4. Réservation et consommation

Une réservation possède un identifiant opaque et lie le package à une
opération donnée. `consume` exige la réservation correspondante, marque le
package comme consommé avant d'exécuter l'opération, puis efface la partie
privée dans un `finally` via `SecretBuffer`.

Le callback de consommation est le seul endroit où la partie privée est
accessible. Le service ne retourne donc pas de clé privée à l'appelant et
empêche toute réutilisation après un traitement réussi ou échoué.

## 5. Limites et périmètre

Le service est local au client et ne fournit pas encore de registre serveur ni
de réservation atomique distribuée. Ces responsabilités appartiennent à M05.
L'effacement JavaScript reste best-effort : les copies internes d'un moteur ou
d'un runtime ne sont pas contrôlables par le service.
