import { describe, expect, it } from "vitest";

import { CryptoProviderError } from "@unchatjs/shared";
import { WebCryptoProvider } from "../src/crypto/web-crypto-provider.js";

const encoder = new TextEncoder();

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

describe("WebCryptoProvider", () => {
  const provider = new WebCryptoProvider();

  it("produit des octets aléatoires de la longueur demandée", () => {
    const first = provider.randomBytes(32);
    const second = provider.randomBytes(32);

    expect(first).toHaveLength(32);
    expect(second).toHaveLength(32);
    expect(hex(first)).not.toBe(hex(second));
  });

  it("calcule SHA-256 sans modifier l'entrée", async () => {
    const input = encoder.encode("abc");
    const original = input.slice();

    const result = await provider.digest("SHA-256", input);

    expect(hex(result)).toBe("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
    expect(input).toEqual(original);
  });

  it("dérive une valeur HKDF déterministe de longueur exacte", async () => {
    const input = {
      ikm: encoder.encode("input-key-material"),
      salt: encoder.encode("salt"),
      info: encoder.encode("context"),
      length: 42,
    };

    const first = await provider.hkdf(input);
    const second = await provider.hkdf(input);

    expect(first).toHaveLength(42);
    expect(second).toEqual(first);
  });

  it("chiffre, authentifie et déchiffre avec AES-GCM", async () => {
    const key = await provider.generateAeadKey("AES-128-GCM");
    const nonce = new Uint8Array(12).fill(7);
    const plaintext = encoder.encode("contenu confidentiel");
    const aad = encoder.encode("message-context");

    const ciphertext = await provider.aeadEncrypt("AES-128-GCM", {
      key,
      nonce,
      plaintext,
      authenticatedData: aad,
    });
    const decrypted = await provider.aeadDecrypt("AES-128-GCM", {
      key,
      nonce,
      ciphertext,
      authenticatedData: aad,
    });

    expect(decrypted).toEqual(plaintext);
    expect(ciphertext).not.toEqual(plaintext);
  });

  it("refuse une donnée AES-GCM altérée", async () => {
    const key = await provider.generateAeadKey("AES-128-GCM");
    const nonce = new Uint8Array(12).fill(3);
    const ciphertext = await provider.aeadEncrypt("AES-128-GCM", {
      key,
      nonce,
      plaintext: encoder.encode("contenu"),
    });
    ciphertext[0] ^= 1;

    const result = provider.aeadDecrypt("AES-128-GCM", {
      key,
      nonce,
      ciphertext,
    });

    await expect(result).rejects.toMatchObject<CryptoProviderError>({
      code: "OPERATION_FAILED",
      name: "CryptoProviderError",
      message: "Échec de l'opération cryptographique : aeadDecrypt",
    });
  });

  it("expose explicitement le support Ed25519 du runtime", async () => {
    try {
      const pair = await provider.generateSignatureKeyPair();
      const message = encoder.encode("signature");
      const signature = await provider.sign(pair.privateKey, message);

      await expect(provider.verify(pair.publicKey, message, signature)).resolves.toBe(true);
      await expect(
        provider.verify(pair.publicKey, encoder.encode("autre"), signature),
      ).resolves.toBe(false);
    } catch (error) {
      expect(error).toMatchObject<CryptoProviderError>({
        code: "UNSUPPORTED",
        name: "CryptoProviderError",
        message: "Primitive non disponible dans ce runtime : Ed25519",
      });
    }
  });

  it("expose explicitement le support X25519 du runtime", async () => {
    try {
      const alice = await provider.generateKeyAgreementKeyPair();
      const bob = await provider.generateKeyAgreementKeyPair();
      const aliceSecret = await provider.deriveKeyAgreement(alice.privateKey, bob.publicKey);
      const bobSecret = await provider.deriveKeyAgreement(bob.privateKey, alice.publicKey);

      expect(aliceSecret).toEqual(bobSecret);
      expect(aliceSecret).toHaveLength(32);
    } catch (error) {
      expect(error).toMatchObject<CryptoProviderError>({
        code: "UNSUPPORTED",
        name: "CryptoProviderError",
        message: "Primitive non disponible dans ce runtime : X25519",
      });
    }
  });
});
