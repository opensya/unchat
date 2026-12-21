import { describe, expect, it } from "vitest";

import {
  FakeMlsEnginePort,
  MemorySnapshotStore,
  MlsRoom,
  RoomError,
  snapshotKeyFromGroupId,
} from "../src/mls/index.js";

const publicPackage = new Uint8Array([1, 2, 3]);
const privatePackage = () => new Uint8Array([9, 8, 7, 6]);

describe("MlsRoom", () => {
  it("crée un groupe, envoie un message et restaure l'état", async () => {
    const store = new MemorySnapshotStore();
    const engine = new FakeMlsEnginePort();
    const room = MlsRoom.open({ engine, store });

    await room.createGroup({
      kind: "group",
      groupId: new Uint8Array([10, 20, 30]),
      publicPackage,
      privatePackage: privatePackage(),
    });

    expect(room.lifecycle).toBe("ready");
    expect(room.epoch).toBe(0n);
    expect(room.memberCount).toBe(1);

    const message = await room.send({ text: "bonjour" });
    expect(message.byteLength).toBeGreaterThan(0);
    expect(room.epoch).toBe(0n);

    const restored = await MlsRoom.restore(new Uint8Array([10, 20, 30]), { engine, store });
    expect(restored.memberCount).toBe(1);
    expect(restored.kind).toBe("group");
    expect(await store.read(snapshotKeyFromGroupId(new Uint8Array([10, 20, 30])))).toBeDefined();
  });

  it("ajoute un membre via commit en attente puis confirm", async () => {
    const store = new MemorySnapshotStore();
    const room = MlsRoom.open({ engine: new FakeMlsEnginePort(), store });

    await room.createGroup({
      publicPackage,
      privatePackage: privatePackage(),
    });

    const pending = await room.addMembers(new Uint8Array([4, 5, 6]));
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
    const room = MlsRoom.open({ engine: new FakeMlsEnginePort(), store });

    await room.createGroup({
      publicPackage,
      privatePackage: privatePackage(),
    });

    await room.addMembers(new Uint8Array([4, 5, 6]));
    await room.reject();

    expect(room.memberCount).toBe(1);
    expect(room.epoch).toBe(0n);
    expect(room.hasPendingCommit).toBe(false);
  });

  it("applique la politique des conversations directes", async () => {
    const store = new MemorySnapshotStore();
    const room = MlsRoom.open({ engine: new FakeMlsEnginePort(), store });

    await room.createGroup({
      kind: "direct",
      publicPackage,
      privatePackage: privatePackage(),
    });

    await room.addMembers(new Uint8Array([4, 5, 6]));
    await room.confirm();

    await expect(room.addMembers(new Uint8Array([7, 8, 9]))).rejects.toBeInstanceOf(RoomError);
    await expect(room.addMembers(new Uint8Array([7, 8, 9]))).rejects.toMatchObject({
      code: "POLICY_VIOLATION",
    });

    await expect(room.removeMember(1)).rejects.toMatchObject({ code: "POLICY_VIOLATION" });
  });

  it("permet à un second membre de rejoindre via Welcome", async () => {
    const store = new MemorySnapshotStore();
    const alice = MlsRoom.open({ engine: new FakeMlsEnginePort(), store });

    await alice.createGroup({
      groupId: new Uint8Array([1, 1, 1]),
      publicPackage,
      privatePackage: privatePackage(),
    });

    const pending = await alice.addMembers(new Uint8Array([4, 5, 6]));
    await alice.confirm();

    const bobStore = new MemorySnapshotStore();
    const bob = MlsRoom.open({ engine: new FakeMlsEnginePort(), store: bobStore });
    await bob.joinGroup({
      welcome: pending.welcome!,
      publicPackage,
      privatePackage: privatePackage(),
    });

    expect(bob.memberCount).toBe(2);
    expect(bob.epoch).toBe(1n);
  });
});
