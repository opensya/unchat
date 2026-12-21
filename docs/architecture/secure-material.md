# Ports d'aléa et de protection du matériel secret

**Issue :** [SPEC-015](https://github.com/opensya/unchat/issues/25)

## 1. Ports partagés

Le package `@unchatjs/shared` expose deux contrats indépendants du moteur MLS :

```ts
interface SecureRandomPort {
  randomBytes(length: number): Uint8Array;
}

interface SecretMaterialPort {
  wipe(bytes: Uint8Array | undefined): void;
  withSecret<T>(bytes: Uint8Array, operation: (secret: Uint8Array) => T): T;
  withSecretAsync<T>(bytes: Uint8Array, operation: (secret: Uint8Array) => Promise<T>): Promise<T>;
}
```

`SecureRandomPort` garantit le point d'injection de l'aléa. Il ne doit pas
être implémenté par `Math.random`.

`SecretMaterialPort` formalise l'effacement best-effort. Les méthodes
`withSecret` et `withSecretAsync` nettoient le buffer dans un bloc `finally`,
que l'opération réussisse ou lève une erreur.

## 2. Adaptateur Web Crypto

`WebCryptoRandomSource` utilise exclusivement `crypto.getRandomValues` et
refuse les longueurs négatives, non entières ou non sûres. Il ne fournit aucun
fallback pseudo-aléatoire silencieux.

Les primitives Web Crypto qui produisent des `CryptoKey` doivent privilégier
`extractable: false`. Une `CryptoKey` non exportable ne peut pas être copiée en
octets par l'appelant ; sa durée de vie reste toutefois dépendante du
garbage collector et du runtime.

## 3. Cycle de vie recommandé

```text
générer -> utiliser dans une portée courte -> consommer/effacer
                         |
                         +-> erreur : effacer dans finally
```

Pour un secret qui doit rester disponible entre deux opérations, conserver un
`SecretBuffer` et appeler `dispose` dès que la transition MLS est terminée.
Pour un secret à usage unique, utiliser `consume` ou `consumeAsync`.

## 4. Limites de JavaScript

L'application ne contrôle pas toutes les copies de mémoire :

- les `Uint8Array.slice`, concaténations et encodages créent des copies ;
- le moteur cryptographique peut copier les données dans une zone native ;
- le garbage collector ne fournit ni calendrier ni primitive d'effacement ;
- le JIT peut réorganiser les accès mémoire ;
- les exceptions, traces et outils de développement peuvent retenir des
  références ;
- une `CryptoKey` non exportable protège contre l'export applicatif, pas contre
  un processus ou un appareil compromis.

Le projet parle donc d'effacement **best-effort** et non de zeroization
physiquement vérifiable. La protection réelle repose aussi sur la réduction de
la durée de vie, la limitation des copies, l'absence de logs et l'isolation du
serveur.
