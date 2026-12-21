# Vue d'ensemble de l'architecture

**Statut :** architecture de référence  
**Issue :** [SPEC-012](https://github.com/opensya/unchat/issues/12)

## 1. Vue logique

```mermaid
flowchart TB
    app["Application intégratrice"]
    client["@unchatjs/client"]
    shared["@unchatjs/shared"]
    server["@unchatjs/server"]
    mls["Adaptateur MLS\n(ts-mls initialement)"]
    keys["KeyStore injecté\n(appareil)"]
    state["StateStore injecté\n(appareil)"]
    transport["Transport injecté"]
    delivery["Stockage / livraison serveur"]

    app --> client
    app --> server
    client --> shared
    server --> shared
    client --> mls
    client --> keys
    client --> state
    client --> transport
    transport <--> delivery
    server --> delivery
```

Le serveur peut recevoir des enveloppes, des messages chiffrés, des Welcomes,
des Commits et des métadonnées nécessaires à la livraison. Il ne reçoit pas les
clés privées ni le plaintext des messages.

## 2. Responsabilités

### Application intégratrice

Elle choisit et fournit le transport, le stockage, l'authentification métier,
la protection locale des clés et l'interface utilisateur. Elle ne doit pas
contourner les ports publics pour accéder aux modules internes.

### Client

Le client coordonne l'identité cryptographique, l'état MLS, les transitions de
groupe, le chiffrement et le déchiffrement. Il valide les données avant de les
remettre à l'application et persiste l'état selon des opérations atomiques.

### Serveur

Le serveur fournit des composants de livraison, de réservation et de stockage
opaque. Il ne possède pas de clé privée, n'importe pas le moteur MLS et ne
contient pas de logique de déchiffrement.

### Shared

`shared` ne dépend d'aucun package interne, moteur MLS, framework ou stockage.
Il contient uniquement des contrats neutres et des validations sans secret ni
effet d'infrastructure.

## 3. Frontières de sécurité

- La frontière appareil / serveur protège les contenus et clés privées.
- La frontière identité métier / identité cryptographique empêche de confondre
  une identité déclarée avec une Credential vérifiée.
- La frontière moteur MLS / infrastructure empêche l'API d'un moteur de devenir
  un contrat public irréversible.
- La frontière état vivant / persistance empêche la réutilisation silencieuse
  d'un état consommé ou la restauration naïve d'un ancien epoch.

Les détails sont décrits dans [les frontières de confiance](../security/trust-boundaries.md),
le [modèle de menace](../security/threat-model.md) et le [cycle de vie des clés](key-lifecycle.md).

## 4. Flux de données

1. L'application fournit une demande au client.
2. Le client valide l'identité, l'état local et les entrées.
3. L'adaptateur MLS produit ou traite une donnée authentifiée.
4. Le client persiste l'état correspondant avant d'exposer le résultat.
5. Le transport transmet uniquement l'enveloppe nécessaire au serveur.
6. Le serveur livre ou stocke cette enveloppe sans déchiffrement.

Une erreur à une étape cryptographique ou de persistance arrête le flux et
remonte une erreur nettoyée. Elle ne déclenche pas de mode dégradé silencieux.

## 5. Évolutivité

Le contrat d'adaptateur permet de remplacer `ts-mls` par une implémentation
compatible, par exemple `mls-rs`, sans modifier les contrats publics de
`@unchatjs/client`. Un remplacement exige toutefois une nouvelle validation de
la suite cryptographique, des formats, des états, des runtimes et de
l'interopérabilité.
