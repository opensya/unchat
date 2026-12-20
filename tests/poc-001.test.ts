/**
 * POC-001 — Génération de deux identités et KeyPackages
 * Suite : MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
 */
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { pathToFileURL } from "node:url";

import {
  decode,
  defaultCredentialTypes,
  keyPackageDecoder,
  makeKeyPackageRef,
  privateKeyPackageDecoder,
  unsafeTestingAuthenticationService,
  type KeyPackage,
  type PrivateKeyPackage,
} from "ts-mls";
import { beforeAll, describe, expect, it } from "vitest";

import { DEFAULT_MLS_CIPHERSUITE, type MlsKeyPackage } from "../src/mls-engine-impl.js";
import {
  KIND_EXTENSION,
  TS_MLS_ENGINE_VERSION,
  TsMlsImpl,
} from "../src/ts-mls/ts-mls-engine-impl.js";

// `verifyKeyPackage` n'est pas exporté publiquement par ts-mls : import interne, réservé aux tests.
const tsMlsDir = dirname(createRequire(import.meta.url).resolve("ts-mls"));
const internal = await import(pathToFileURL(join(tsMlsDir, "keyPackage.js")).href);
const verifyKeyPackage: (kp: KeyPackage, signature: unknown) => Promise<boolean> =
  internal.verifyKeyPackage;

const SUITE_ID = 1; // MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
const MLS_10 = 1;

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const isAllZero = (bytes: Uint8Array) => bytes.every((b) => b === 0);
const contains = (haystack: Uint8Array, needle: Uint8Array) =>
  Buffer.from(haystack).includes(Buffer.from(needle));
const text = (s: string) => new TextEncoder().encode(s);

function mustDecode<T>(decoder: Parameters<typeof decode<T>>[0], bytes: Uint8Array): T {
  const value = decode(decoder, bytes.slice());
  if (!value) throw new Error("décodage TLS impossible");
  return value;
}

describe("POC-001 — deux identités et KeyPackages", () => {
  let alice: TsMlsImpl;
  let bob: TsMlsImpl;
  let aliceKp: MlsKeyPackage;
  let bobKp: MlsKeyPackage;
  let aPub: KeyPackage;
  let aPub2: KeyPackage;
  let bPub: KeyPackage;
  let aPriv: PrivateKeyPackage;
  let bPriv: PrivateKeyPackage;

  beforeAll(async () => {
    alice = await TsMlsImpl.create({
      authService: unsafeTestingAuthenticationService,
      identity: "alice",
    });
    bob = await TsMlsImpl.create({
      authService: unsafeTestingAuthenticationService,
      identity: "bob",
    });

    aliceKp = await alice.generateKeyPackage();
    bobKp = await bob.generateKeyPackage();
    const aliceKp2 = await alice.generateKeyPackage();

    aPub = mustDecode(keyPackageDecoder, aliceKp.publicPackage);
    bPub = mustDecode(keyPackageDecoder, bobKp.publicPackage);
    aPub2 = mustDecode(keyPackageDecoder, aliceKp2.publicPackage);
    aPriv = mustDecode(privateKeyPackageDecoder, aliceKp.privatePackage);
    bPriv = mustDecode(privateKeyPackageDecoder, bobKp.privatePackage);
  });

  it("utilise la suite standard par défaut", () => {
    expect(DEFAULT_MLS_CIPHERSUITE).toBe("MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519");
    expect(aPub.cipherSuite).toBe(SUITE_ID);
    expect(bPub.cipherSuite).toBe(SUITE_ID);
    expect(aPub.version).toBe(MLS_10);
  });

  it("produit des octets publics et privés non vides", () => {
    for (const kp of [aliceKp, bobKp]) {
      expect(kp.publicPackage.length).toBeGreaterThan(0);
      expect(kp.privatePackage.length).toBeGreaterThan(0);
    }
  });

  it("porte l'identité demandée dans un credential basic", () => {
    const decoder = new TextDecoder();
    for (const [pub, name] of [
      [aPub, "alice"],
      [bPub, "bob"],
    ] as const) {
      const credential = pub.leafNode.credential as {
        credentialType: number;
        identity: Uint8Array;
      };
      expect(credential.credentialType).toBe(defaultCredentialTypes.basic);
      expect(decoder.decode(credential.identity)).toBe(name);
    }
  });

  it("a une signature de KeyPackage valide", async () => {
    for (const pub of [aPub, bPub, aPub2]) {
      expect(await verifyKeyPackage(pub, alice.impl.signature)).toBe(true);
    }
  });

  it("détecte un KeyPackage altéré", async () => {
    const wrongInitKey: KeyPackage = { ...aPub, initKey: bPub.initKey };
    expect(await verifyKeyPackage(wrongInitKey, alice.impl.signature)).toBe(false);

    const flipped = Uint8Array.from(aPub.signature, (b, i) => (i === 0 ? b ^ 1 : b));
    const wrongSignature: KeyPackage = { ...aPub, signature: flipped };
    expect(await verifyKeyPackage(wrongSignature, alice.impl.signature)).toBe(false);
  });

  it("a une durée de vie valide", () => {
    const now = BigInt(Math.floor(Date.now() / 1000));
    const { lifetime } = aPub.leafNode as unknown as {
      lifetime?: { notBefore: bigint; notAfter: bigint };
    };

    expect(lifetime).toBeDefined();
    expect(lifetime!.notBefore).toBeLessThanOrEqual(now);
    expect(lifetime!.notAfter).toBeGreaterThan(now);
  });

  it("déclare l'extension de room (0xf001) dans ses capabilities", () => {
    const { capabilities } = aPub.leafNode as unknown as { capabilities: { extensions: number[] } };
    expect(capabilities.extensions).toContain(KIND_EXTENSION);
  });

  it("donne des clés publiques distinctes à deux identités", () => {
    expect(hex(aPub.initKey)).not.toBe(hex(bPub.initKey));
    expect(hex(aPub.leafNode.hpkePublicKey)).not.toBe(hex(bPub.leafNode.hpkePublicKey));
    expect(hex(aPub.leafNode.signaturePublicKey)).not.toBe(hex(bPub.leafNode.signaturePublicKey));
  });

  it("donne des clés distinctes à deux KeyPackages de la même identité (usage unique)", async () => {
    expect(hex(aPub.initKey)).not.toBe(hex(aPub2.initKey));
    expect(hex(aPub.leafNode.hpkePublicKey)).not.toBe(hex(aPub2.leafNode.hpkePublicKey));
    expect(hex(aPub.leafNode.signaturePublicKey)).not.toBe(hex(aPub2.leafNode.signaturePublicKey));

    const ref1 = await makeKeyPackageRef(aPub, alice.impl.hash);
    const ref2 = await makeKeyPackageRef(aPub2, alice.impl.hash);
    expect(hex(ref1)).not.toBe(hex(ref2));
  });

  it("associe la clé privée de signature à la clé publique", async () => {
    const message = text("poc-001");
    const signature = await alice.impl.signature.sign(aPriv.signaturePrivateKey, message);

    expect(
      await alice.impl.signature.verify(aPub.leafNode.signaturePublicKey, message, signature),
    ).toBe(true);
    expect(
      await alice.impl.signature.verify(bPub.leafNode.signaturePublicKey, message, signature),
    ).toBe(false);
  });

  it("associe les clés privées HPKE (init et leaf) aux clés publiques", async () => {
    const { hpke } = alice.impl;
    const info = text("poc-001");
    const plain = text("secret de test");

    const cases = [
      {
        name: "init",
        publicKey: aPub.initKey,
        ok: aPriv.initPrivateKey,
        wrong: bPriv.initPrivateKey,
      },
      {
        name: "leaf",
        publicKey: aPub.leafNode.hpkePublicKey,
        ok: aPriv.hpkePrivateKey,
        wrong: bPriv.hpkePrivateKey,
      },
    ];

    for (const { name, publicKey, ok, wrong } of cases) {
      const { ct, enc } = await hpke.seal(await hpke.importPublicKey(publicKey), plain, info);

      const opened = await hpke.open(await hpke.importPrivateKey(ok.slice()), enc, ct, info);
      expect(Buffer.from(opened).toString(), name).toBe("secret de test");

      await expect(
        hpke.open(await hpke.importPrivateKey(wrong.slice()), enc, ct, info),
        name,
      ).rejects.toThrow();
    }
  });

  it("ne met aucune clé privée dans le paquet public", () => {
    for (const [publicPackage, priv] of [
      [aliceKp.publicPackage, aPriv],
      [bobKp.publicPackage, bPriv],
    ] as const) {
      expect(contains(publicPackage, priv.initPrivateKey)).toBe(false);
      expect(contains(publicPackage, priv.hpkePrivateKey)).toBe(false);
      expect(contains(publicPackage, priv.signaturePrivateKey)).toBe(false);
    }
  });

  it("ne renvoie pas des octets privés effacés par erreur", () => {
    expect(isAllZero(aliceKp.privatePackage)).toBe(false);
    expect(isAllZero(aPriv.initPrivateKey)).toBe(false);
    expect(isAllZero(aPriv.signaturePrivateKey)).toBe(false);
  });

  it("déclare la version de ts-mls attendue", () => {
    expect(TS_MLS_ENGINE_VERSION).toBe("2.0.0");
  });
});
