import { describe, expect, it, vi } from "vitest";

import {
  bestEffortSecretMaterial,
  SecretBuffer,
  wipeBytes,
  type SecureRandomPort,
} from "../../packages/shared/src/secure-material.js";
import { WebCryptoRandomSource } from "../../packages/client/src/crypto/web-crypto-random.js";

describe("gestion du matériel secret", () => {
  it("efface le buffer en place", () => {
    const secret = new Uint8Array([1, 2, 3, 4]);

    wipeBytes(secret);

    expect(secret).toEqual(new Uint8Array(4));
  });

  it("efface un secret après une consommation synchrone", () => {
    const buffer = new SecretBuffer(new Uint8Array([9, 8, 7]));
    let observed: Uint8Array | undefined;

    buffer.consume((secret) => {
      observed = secret;
      expect(secret).toEqual(new Uint8Array([9, 8, 7]));
    });

    expect(observed).toEqual(new Uint8Array(3));
    expect(buffer.isDisposed).toBe(true);
    expect(() => buffer.consume(() => undefined)).toThrow("Le matériel secret a déjà été consommé");
  });

  it("efface un secret après une consommation asynchrone en cas d'erreur", async () => {
    const buffer = new SecretBuffer(new Uint8Array([5, 4, 3]));
    let observed: Uint8Array | undefined;

    await expect(
      buffer.consumeAsync(async (secret) => {
        observed = secret;
        await Promise.resolve();
        throw new Error("échec contrôlé");
      }),
    ).rejects.toThrow("échec contrôlé");

    expect(observed).toEqual(new Uint8Array(3));
    expect(buffer.isDisposed).toBe(true);
  });

  it("n'expose pas le secret dans l'erreur de consommation", () => {
    const secret = new Uint8Array([0xde, 0xad, 0xbe, 0xef]);
    const buffer = new SecretBuffer(secret);

    buffer.dispose();

    expect(() => buffer.consume(() => undefined)).toThrowError(
      expect.not.objectContaining({ message: expect.stringContaining("deadbeef") }),
    );
  });

  it("efface le secret géré par le port après une opération", () => {
    const secret = new Uint8Array([1, 1, 2, 3, 5]);

    bestEffortSecretMaterial.withSecret(secret, (value) => {
      expect(value).toBe(secret);
    });

    expect(secret).toEqual(new Uint8Array(5));
  });
});

describe("source d'aléa Web Crypto", () => {
  it("utilise getRandomValues et n'utilise pas Math.random", () => {
    const getRandomValues = vi.fn((bytes: Uint8Array) => {
      bytes.fill(42);
      return bytes;
    });
    const mathRandom = vi.spyOn(Math, "random");
    const source: SecureRandomPort = new WebCryptoRandomSource({
      getRandomValues,
    } as unknown as Crypto);

    expect(source.randomBytes(16)).toEqual(new Uint8Array(16).fill(42));
    expect(getRandomValues).toHaveBeenCalledOnce();
    expect(mathRandom).not.toHaveBeenCalled();
  });

  it("refuse une longueur invalide", () => {
    const source = new WebCryptoRandomSource({
      getRandomValues: (bytes: Uint8Array) => bytes,
    } as unknown as Crypto);

    expect(() => source.randomBytes(-1)).toThrow(RangeError);
    expect(() => source.randomBytes(Number.NaN)).toThrow(RangeError);
  });
});
