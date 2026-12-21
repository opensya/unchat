# Probes de compatibilité des runtimes

Ce dossier contient des scripts reproductibles qui vérifient les capacités
réelles des environnements JavaScript ciblés par [SPEC-006](https://github.com/opensya/unchat/issues/6).

## Probe Web Crypto

Le script `runtime-probe.mjs` exécute de vraies opérations sur
`globalThis.crypto.subtle` : CSPRNG, SHA-256, HMAC, HKDF, AES-GCM, génération de
clés X25519 et Ed25519, ainsi qu'export/import de clés.

Exécution avec Node.js :

```bash
node experiments/runtime-compatibility/runtime-probe.mjs
```

Le script retourne un rapport JSON sur la sortie standard et termine avec un
code différent de zéro si une capacité échoue.

## Runtimes à tester

Le même script ESM doit être exécuté lorsque le runtime le permet :

```bash
bun experiments/runtime-compatibility/runtime-probe.mjs
deno run --allow-env experiments/runtime-compatibility/runtime-probe.mjs
```

Pour un navigateur ou un Web Worker, le code du probe peut être importé depuis
une page ou un worker. Les résultats doivent conserver le runtime, sa version,
le système, la liste des capacités et les erreurs observées.

Un succès de Web Crypto ne suffit pas à déclarer le runtime compatible avec le
client : les scénarios MLS, la persistance et la restauration des POC-011 à
POC-014 doivent également passer.
