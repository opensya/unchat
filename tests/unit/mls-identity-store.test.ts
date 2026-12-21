import { describe, expect, it } from "vitest";

import { MlsIdentityStore } from "../../packages/client/src/identity/mls-identity-store.js";
import type { IdentityCryptoProvider, MlsCredential } from "../../packages/shared/src/identity.js";

interface TestKey {
  readonly id: string;
}

const encoder = new TextEncoder();

function createTestCrypto(): IdentityCryptoProvider<TestKey> {
  let counter = 0;
  return {
    randomBytes(length) {
      return new Uint8Array(length).fill(7 + counter);
    },
    async generateSignatureKeyPair() {
      counter += 1;
      return {
        publicKey: { id: `public-${counter}` },
        privateKey: { id: `private-${counter}` },
      };
    },
    async sign(privateKey, data) {
      return encoder.encode(`${privateKey.id.replace("private", "public")}:${hex(data)}`);
    },
    async verify(publicKey, data, signature) {
      return new TextDecoder().decode(signature) === `${publicKey.id}:${hex(data)}`;
    },
  };
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

describe("MlsIdentityStore", () => {
  it("crée une identité indépendante par appareil", async () => {
    const store = new MlsIdentityStore(createTestCrypto(), { now: () => 1_000 });
    const businessIdentity = { id: "user-123" };

    const first = await store.create({ businessIdentity, deviceId: "device-a" });
    const second = await store.create({ businessIdentity, deviceId: "device-b" });

    expect(first.deviceId).not.toBe(second.deviceId);
    expect(first.publicKey).not.toBe(second.publicKey);
    expect(first.credential.kind).toBe("production");
    expect(first.credential.businessIdentity).toEqual(businessIdentity);
  });

  it("valide l'association entre la Credential et l'identité attendue", async () => {
    const store = new MlsIdentityStore(createTestCrypto(), { now: () => 1_000 });
    const device = await store.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-a",
    });

    await expect(store.validateCredential(device.credential, { id: "user-123" })).resolves.toEqual(
      device,
    );
    await expect(store.sign("device-a", encoder.encode("preuve"))).resolves.toBeInstanceOf(
      Uint8Array,
    );
  });

  it("refuse une Credential de test", async () => {
    const store = new MlsIdentityStore(createTestCrypto(), { now: () => 1_000 });
    const device = await store.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-a",
    });
    const testCredential: MlsCredential<TestKey> = { ...device.credential, kind: "test" };

    await expect(store.validateCredential(testCredential)).rejects.toMatchObject({
      code: "INVALID_CREDENTIAL",
      name: "MlsIdentityError",
    });
  });

  it("refuse une Credential expirée ou incohérente", async () => {
    const store = new MlsIdentityStore(createTestCrypto(), { now: () => 1_000 });
    const device = await store.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-a",
    });
    const expiredStore = new MlsIdentityStore(createTestCrypto(), { now: () => 40_000_000_000 });

    await expect(expiredStore.validateCredential(device.credential)).rejects.toMatchObject({
      code: "EXPIRED_CREDENTIAL",
    });
    await expect(
      store.validateCredential(device.credential, { id: "other-user" }),
    ).rejects.toMatchObject({ code: "UNAUTHORIZED" });
  });

  it("refuse une signature de Credential invalide sans exposer de secret", async () => {
    const store = new MlsIdentityStore(createTestCrypto(), { now: () => 1_000 });
    const device = await store.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-a",
    });
    const invalidCredential: MlsCredential<TestKey> = {
      ...device.credential,
      signature: encoder.encode("signature-invalide"),
    };

    await expect(store.validateCredential(invalidCredential)).rejects.toMatchObject({
      code: "INVALID_CREDENTIAL",
      message: "La signature de la Credential est invalide",
    });
  });

  it("refuse une incohérence de clé publique lors de l'autorisation", async () => {
    const crypto = createTestCrypto();
    const store = new MlsIdentityStore(crypto, { now: () => 1_000 });
    const local = await store.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-a",
    });
    const otherStore = new MlsIdentityStore(crypto, { now: () => 1_000 });
    const other = await otherStore.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-a",
    });
    const incoherentCredential: MlsCredential<TestKey> = {
      ...other.credential,
      deviceId: local.deviceId,
    };

    await expect(store.authorize(incoherentCredential, { id: "user-123" })).rejects.toMatchObject({
      code: "INVALID_CREDENTIAL",
    });
  });
});
