import { describe, expect, it } from "vitest";
import { unsafeTestingAuthenticationService } from "ts-mls";
import { bestEffortSecretMaterial, type SecretMaterialPort } from "@unchatjs/shared";

import {
  MemorySnapshotStore,
  MlsRoom,
  RoomError,
  snapshotKeyFromGroupId,
  TsMlsEnginePort,
  TsMlsKeyPackageProvider,
} from "../src/mls/index.js";

interface TestCredential {
  readonly deviceId: string;
}

const groupId = new Uint8Array([10, 20, 30]);

async function generateKeyPackage(deviceId: string) {
  const provider = new TsMlsKeyPackageProvider<TestCredential>();
  return provider.generate({ credential: { deviceId } });
}

async function openRoom(input: {
  readonly deviceId: string;
  readonly store: MemorySnapshotStore;
  readonly kind?: "direct" | "group";
  readonly id?: Uint8Array;
  readonly secrets?: SecretMaterialPort;
}) {
  const keyPackage = await generateKeyPackage(input.deviceId);
  const engine = await TsMlsEnginePort.create({
    authService: unsafeTestingAuthenticationService,
    identity: input.deviceId,
  });
  const room = MlsRoom.open({
    engine,
    store: input.store,
    ...(input.secrets === undefined ? {} : { secrets: input.secrets }),
  });

  await room.createGroup({
    kind: input.kind,
    groupId: input.id,
    publicPackage: keyPackage.publicPackage,
    privatePackage: keyPackage.privatePackage,
  });

  return { engine, keyPackage, room };
}

function requireWelcome(welcome: Uint8Array | undefined): Uint8Array {
  if (welcome === undefined) {
    throw new Error("Le commit de test doit contenir un Welcome");
  }
  return welcome;
}

describe("MlsRoom", () => {
  it("crée un groupe, envoie un message et restaure l'état", async () => {
    const store = new MemorySnapshotStore();
    const { engine, room } = await openRoom({
      deviceId: "alice",
      id: groupId,
      store,
    });

    expect(room.lifecycle).toBe("ready");
    expect(room.epoch).toBe(0n);
    expect(room.memberCount).toBe(1);

    const message = await room.send({ text: "bonjour" });
    expect(message.byteLength).toBeGreaterThan(0);
    expect(room.epoch).toBe(0n);

    const restored = await MlsRoom.restore(groupId, { engine, store });
    expect(restored.memberCount).toBe(1);
    expect(restored.kind).toBe("group");
    await expect(store.read(snapshotKeyFromGroupId(groupId))).resolves.toBeDefined();
  });

  it("ajoute un membre via commit en attente puis confirme", async () => {
    const store = new MemorySnapshotStore();
    const { room } = await openRoom({ deviceId: "alice", store });
    const bobPackage = await generateKeyPackage("bob");

    const pending = await room.addMembers(bobPackage.publicPackage);
    expect(room.hasPendingCommit).toBe(true);
    expect(pending.welcome).toBeDefined();
    expect(room.lifecycle).toBe("commit-pending");

    await expect(room.send({ text: "trop tôt" })).rejects.toMatchObject({
      code: "COMMIT_PENDING",
    });

    await room.confirm();
    expect(room.hasPendingCommit).toBe(false);
    expect(room.memberCount).toBe(2);
    expect(room.epoch).toBe(1n);
  });

  it("rejette un commit en attente sans avancer l'epoch de groupe", async () => {
    const store = new MemorySnapshotStore();
    const { room } = await openRoom({ deviceId: "alice", store });
    const bobPackage = await generateKeyPackage("bob");

    await room.addMembers(bobPackage.publicPackage);
    await room.reject();

    expect(room.memberCount).toBe(1);
    expect(room.epoch).toBe(0n);
    expect(room.hasPendingCommit).toBe(false);
  });

  it("efface les états secrets d'un commit en attente lors de dispose", async () => {
    const wiped: Uint8Array[] = [];
    const beforeWipe: Uint8Array[] = [];
    const secrets: SecretMaterialPort = {
      ...bestEffortSecretMaterial,
      wipe(bytes) {
        if (bytes) {
          beforeWipe.push(bytes.slice());
          wiped.push(bytes);
        }
        bestEffortSecretMaterial.wipe(bytes);
      },
    };
    const store = new MemorySnapshotStore();
    const { room } = await openRoom({ deviceId: "alice", store, secrets });
    const bobPackage = await generateKeyPackage("bob");
    beforeWipe.length = 0;
    wiped.length = 0;

    await room.addMembers(bobPackage.publicPackage);
    room.dispose();

    expect(room.lifecycle).toBe("disposed");
    expect(beforeWipe).toHaveLength(2);
    expect(beforeWipe.every((state) => state.some((byte) => byte !== 0))).toBe(true);
    expect(wiped.every((state) => state.every((byte) => byte === 0))).toBe(true);
  });

  it("applique la politique des conversations directes", async () => {
    const store = new MemorySnapshotStore();
    const { room } = await openRoom({ deviceId: "alice", kind: "direct", store });
    const bobPackage = await generateKeyPackage("bob");
    const charliePackage = await generateKeyPackage("charlie");

    await room.addMembers(bobPackage.publicPackage);
    await room.confirm();

    await expect(room.addMembers(charliePackage.publicPackage)).rejects.toBeInstanceOf(RoomError);
    await expect(room.addMembers(charliePackage.publicPackage)).rejects.toMatchObject({
      code: "POLICY_VIOLATION",
    });
    await expect(room.removeMember(1)).rejects.toMatchObject({ code: "POLICY_VIOLATION" });
  });

  it("permet à un second membre de rejoindre via Welcome", async () => {
    const aliceStore = new MemorySnapshotStore();
    const { room: alice } = await openRoom({
      deviceId: "alice",
      id: new Uint8Array([1, 1, 1]),
      store: aliceStore,
    });
    const bobPackage = await generateKeyPackage("bob");

    const pending = await alice.addMembers(bobPackage.publicPackage);
    const welcome = requireWelcome(pending.welcome);
    await alice.confirm();

    const bobEngine = await TsMlsEnginePort.create({
      authService: unsafeTestingAuthenticationService,
      identity: "bob",
    });
    const bobStore = new MemorySnapshotStore();
    const bob = MlsRoom.open({ engine: bobEngine, store: bobStore });
    await bob.joinGroup({
      welcome,
      publicPackage: bobPackage.publicPackage,
      privatePackage: bobPackage.privatePackage,
    });

    expect(bob.memberCount).toBe(2);
    expect(bob.epoch).toBe(1n);
  });
});
