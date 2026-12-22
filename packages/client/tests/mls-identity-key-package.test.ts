import { describe, expect, it } from "vitest";
import { decode, keyPackageDecoder, unsafeTestingAuthenticationService } from "ts-mls";

import {
  MlsIdentityKeyPackageService,
  MlsIdentityStore,
  MlsRoom,
  MemorySnapshotStore,
  TsMlsEnginePort,
} from "../src/index.js";
import type { IdentityCryptoProvider, MlsCredential } from "@unchatjs/shared";

interface TestKey {
  readonly id: string;
}

const encoder = new TextEncoder();

function createTestCrypto(): IdentityCryptoProvider<TestKey> {
  let counter = 0;
  return {
    randomBytes(length) {
      return new Uint8Array(length).fill(7);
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

function createIdSource() {
  return {
    randomBytes(length: number) {
      return new Uint8Array(length).fill(11);
    },
  };
}

function hex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, "0")).join("");
}

async function createIdentity(deviceId: string) {
  const store = new MlsIdentityStore(createTestCrypto(), { now: () => 1_000 });
  const device = await store.create({
    businessIdentity: { id: "user-123" },
    deviceId,
  });
  const service = new MlsIdentityKeyPackageService({
    identityStore: store,
    idSource: createIdSource(),
    expectedBusinessIdentity: { id: "user-123" },
  });
  return { device, service, store };
}

function requireWelcome(welcome: Uint8Array | undefined): Uint8Array {
  if (welcome === undefined) {
    throw new Error("Le commit de test doit contenir un Welcome");
  }
  return welcome;
}

describe("raccordement identité et KeyPackages", () => {
  it("valide la Credential avant génération et consomme le secret une seule fois", async () => {
    const { device, service } = await createIdentity("device-a");
    const published = await service.generate({ credential: device.credential });

    expect(published.state).toBe("available");
    expect(published.publicPackage.byteLength).toBeGreaterThan(0);

    const reserved = service.reserve(published.packageId, "operation-a");
    expect(reserved.state).toBe("reserved");
    await service.validate(published.packageId);

    let privateLength = 0;
    await service.consume(published.packageId, "operation-a", async (privatePackage) => {
      privateLength = privatePackage.byteLength;
    });

    expect(privateLength).toBeGreaterThan(0);
    expect(service.publish(published.packageId).state).toBe("consumed");
    await expect(service.validate(published.packageId)).rejects.toMatchObject({
      code: "INVALID_STATE",
    });
  });

  it("encode deviceId par défaut et accepte une identité MLS extensible", async () => {
    const { device, store } = await createIdentity("device-b");
    const service = new MlsIdentityKeyPackageService({
      identityStore: store,
      idSource: createIdSource(),
      identityOf: (credential: MlsCredential<TestKey>) =>
        `${credential.businessIdentity.id}:${credential.deviceId}`,
    });
    const published = await service.generate({ credential: device.credential });
    const decoded = decode(keyPackageDecoder, published.publicPackage);

    if (decoded === undefined) {
      throw new Error("Le KeyPackage public de test est illisible");
    }
    expect(new TextDecoder().decode(decoded.leafNode.credential.identity)).toBe(
      "user-123:device-b",
    );
  });

  it("relie le cycle de vie du KeyPackage à la création et à la jonction d'une room", async () => {
    const aliceIdentity = await createIdentity("alice");
    const bobIdentity = await createIdentity("bob");
    const alicePackage = await aliceIdentity.service.generate({
      credential: aliceIdentity.device.credential,
    });
    const bobPackage = await bobIdentity.service.generate({
      credential: bobIdentity.device.credential,
    });

    const aliceEngine = await TsMlsEnginePort.create({
      authService: unsafeTestingAuthenticationService,
      identity: "alice",
    });
    const alice = MlsRoom.open({
      engine: aliceEngine,
      store: new MemorySnapshotStore(),
    });
    await alice.createGroupFromKeyPackage({
      packageService: aliceIdentity.service,
      packageId: alicePackage.packageId,
      reservationId: "create-alice",
      groupId: new Uint8Array([1, 2, 3]),
    });

    const pending = await alice.addMembers(bobPackage.publicPackage);
    await alice.confirm();

    const bobEngine = await TsMlsEnginePort.create({
      authService: unsafeTestingAuthenticationService,
      identity: "bob",
    });
    const bob = MlsRoom.open({
      engine: bobEngine,
      store: new MemorySnapshotStore(),
    });
    await bob.joinGroupFromKeyPackage({
      packageService: bobIdentity.service,
      packageId: bobPackage.packageId,
      reservationId: "join-bob",
      welcome: requireWelcome(pending.welcome),
    });

    expect(alice.memberCount).toBe(2);
    expect(bob.memberCount).toBe(2);
    expect(aliceIdentity.service.publish(alicePackage.packageId).state).toBe("consumed");
    expect(bobIdentity.service.publish(bobPackage.packageId).state).toBe("consumed");
  });

  it("refuse une Credential qui ne correspond pas à l'identité métier attendue", async () => {
    const { device, store } = await createIdentity("device-c");
    const service = new MlsIdentityKeyPackageService({
      identityStore: store,
      idSource: createIdSource(),
      expectedBusinessIdentity: { id: "other-user" },
    });

    await expect(service.generate({ credential: device.credential })).rejects.toMatchObject({
      code: "UNAUTHORIZED",
    });
  });
});
