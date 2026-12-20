# ADR-0002 — Suite cryptographique MLS initiale

**Statut :** accepté sous conditions  
**Issue :** [SPEC-003](https://github.com/opensya/unchat/issues/3)  
**Date :** 20 décembre 2026

## Contexte

Le projet doit choisir une suite MLS commune aux clients afin de garantir l'interopérabilité et de limiter la surface cryptographique.

`ts-mls` permet également d'expérimenter des suites X-Wing et ML-KEM. Ces suites ne doivent pas être confondues avec la suite standard de la première version.

## Décision

La suite MLS initiale est :

```text
MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
```

Cette suite est utilisée par défaut dans les tests, l'adaptateur `ts-mls` et les futures implémentations compatibles.

La suite `MLS_256_XWING_AES256GCM_SHA512_Ed25519` est réservée aux expérimentations post-quantiques et ne doit pas être utilisée pour les communications de production ou les tests d'interopérabilité principaux.

## Raisons

- suite obligatoire de MLS 1.0 ;
- supportée par `ts-mls` ;
- primitives standardisées et largement disponibles ;
- meilleure probabilité d'interopérabilité ;
- niveau de sécurité adapté à la première version ;
- choix cohérent avec Node.js et les navigateurs ciblés.

## Conséquences

- la première version ne revendique pas de résistance post-quantique ;
- les clients d'un même groupe doivent négocier la même suite ;
- une future suite nécessite une nouvelle décision, des tests et une politique de migration ;
- une suite expérimentale ne doit jamais être activée par défaut ;
- la suite ne remplace pas les exigences de gestion des identités, de persistance et de révocation.

## Validation

- [ ] vérifier la suite dans chaque KeyPackage ;
- [ ] vérifier la suite dans chaque snapshot ;
- [ ] refuser les groupes utilisant une suite non autorisée ;
- [ ] exécuter les vecteurs RFC ;
- [ ] exécuter les tests d'interopérabilité ;
- [ ] documenter toute extension ou suite future dans une nouvelle ADR.

## Références

- [RFC 9420 — The Messaging Layer Security Protocol](https://www.rfc-editor.org/rfc/rfc9420.html)
- [Registre IANA MLS](https://www.iana.org/assignments/mls)
- [ADR-0001 — Choix du moteur MLS](./0001-mls-engine.md)
