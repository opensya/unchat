import { describe, expect, it, vi } from "vitest";

import { DeviceAuthorizationService } from "../../packages/client/src/identity/device-authorization-service.js";
import { MlsIdentityStore } from "../../packages/client/src/identity/mls-identity-store.js";
import type { IdentityCryptoProvider } from "../../packages/shared/src/identity.js";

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

function createFixture() {
  const crypto = createTestCrypto();
  const identity = new MlsIdentityStore(crypto, { now: () => 1_000 });
  const transitions = vi.fn(
    async ({ deviceId, groupIds }: { deviceId: string; groupIds: readonly string[] }) =>
      groupIds.map((groupId) => ({
        groupId,
        epoch: 2n,
        commit: new Uint8Array([1, 2, 3]),
        removedDeviceId: deviceId,
      })),
  );
  const service = new DeviceAuthorizationService({
    identity,
    crypto,
    revocation: { revokeDevice: transitions },
    now: () => 1_000,
  });
  return { identity, service, transitions };
}

describe("DeviceAuthorizationService", () => {
  it("exige la preuve du nouvel appareil et d'un appareil déjà autorisé", async () => {
    const { identity, service } = createFixture();
    const first = await identity.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-a",
    });
    const second = await identity.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-b",
    });
    await service.registerInitial(first);

    const challenge = await service.createChallenge({
      credential: second.credential,
      authorizerDeviceId: first.deviceId,
    });
    const request = await service.signChallenge(challenge, second.deviceId);
    await expect(service.authorize(request)).resolves.toMatchObject({
      deviceId: "device-b",
      state: "authorized",
    });
  });

  it("refuse une preuve falsifiée et une autorisation concurrente", async () => {
    const { identity, service } = createFixture();
    const first = await identity.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-a",
    });
    const second = await identity.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-b",
    });
    await service.registerInitial(first);
    const challenge = await service.createChallenge({
      credential: second.credential,
      authorizerDeviceId: first.deviceId,
    });
    const request = await service.signChallenge(challenge, second.deviceId);
    const invalid = { ...request, requesterSignature: encoder.encode("falsifie") };

    await expect(service.authorize(invalid)).rejects.toMatchObject({ code: "INVALID_PROOF" });
    const results = await Promise.allSettled([
      service.authorize(request),
      service.authorize(request),
    ]);
    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
  });

  it("révoque cryptographiquement un appareil perdu et bloque son réaccès", async () => {
    const { identity, service, transitions } = createFixture();
    const first = await identity.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-a",
    });
    const second = await identity.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-b",
    });
    await service.registerInitial(first);
    const challenge = await service.createChallenge({
      credential: second.credential,
      authorizerDeviceId: first.deviceId,
    });
    await service.authorize(await service.signChallenge(challenge, second.deviceId));

    await expect(service.revoke(second.deviceId, ["group-a", "group-b"])).resolves.toHaveLength(2);
    expect(transitions).toHaveBeenCalledWith({
      deviceId: "device-b",
      groupIds: ["group-a", "group-b"],
    });
    expect(service.get(second.deviceId).state).toBe("revoked");
    expect(() => service.assertAuthorized(second.deviceId)).toThrowError(
      "L'appareil n'est plus autorisé",
    );
    await expect(identity.sign(second.deviceId, encoder.encode("message"))).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });

  it("ne révoque pas localement si la transition MLS échoue", async () => {
    const { identity, service } = createFixture();
    const first = await identity.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-a",
    });
    const second = await identity.create({
      businessIdentity: { id: "user-123" },
      deviceId: "device-b",
    });
    await service.registerInitial(first);
    const challenge = await service.createChallenge({
      credential: second.credential,
      authorizerDeviceId: first.deviceId,
    });
    await service.authorize(await service.signChallenge(challenge, second.deviceId));

    const failingTransition = vi.fn(async () => {
      throw new Error("offline");
    });
    const failing = new DeviceAuthorizationService({
      identity,
      crypto: createTestCrypto(),
      revocation: { revokeDevice: failingTransition },
      now: () => 1_000,
    });
    await failing.registerInitial(first);
    const failingChallenge = await failing.createChallenge({
      credential: second.credential,
      authorizerDeviceId: first.deviceId,
    });
    await failing.authorize(await failing.signChallenge(failingChallenge, second.deviceId));
    await expect(failing.revoke(second.deviceId, ["group-a"])).rejects.toMatchObject({
      code: "TRANSITION_FAILED",
    });
    expect(failing.get(second.deviceId).state).toBe("authorized");
    await expect(identity.sign(second.deviceId, encoder.encode("message"))).resolves.toBeInstanceOf(
      Uint8Array,
    );
  });
});
