import { describe, expect, it } from "vitest";

import {
  SnapshotPersistenceError,
  type CryptographicSnapshot,
} from "../../packages/shared/src/persistence.js";
import { MemorySnapshotStore } from "../helpers/memory-snapshot-store.js";

const snapshot = (revision: number): CryptographicSnapshot => ({
  format: "mls-state-v1",
  revision,
  epoch: BigInt(revision),
  groupId: new Uint8Array([1, 2, 3]),
  state: new Uint8Array([revision, 9, 8]),
});

describe("TransactionalSnapshotStore", () => {
  it("signale explicitement un état absent", async () => {
    const store = new MemorySnapshotStore();

    await expect(store.read("group-a")).resolves.toBeUndefined();
  });

  it("écrit atomiquement et retourne une copie défensive", async () => {
    const store = new MemorySnapshotStore();
    const initial = snapshot(1);

    await store.replace("group-a", undefined, initial);
    initial.state[0] = 99;

    const stored = await store.read("group-a");
    expect(stored).toEqual(snapshot(1));
    expect(stored).not.toBe(initial);
  });

  it("refuse une révision concurrente obsolète", async () => {
    const store = new MemorySnapshotStore();
    await store.replace("group-a", undefined, snapshot(1));
    const current = await store.read("group-a");
    const revision = current?.revision;

    const results = await Promise.allSettled([
      store.replace("group-a", revision, snapshot(2)),
      store.replace("group-a", revision, snapshot(2)),
    ]);

    expect(results.filter((result) => result.status === "fulfilled")).toHaveLength(1);
    expect(results.filter((result) => result.status === "rejected")).toHaveLength(1);
    expect((await store.read("group-a"))?.revision).toBe(2);
  });

  it("ne remplace pas l'état si l'écriture est interrompue", async () => {
    let interrupt = true;
    const store = new MemorySnapshotStore(() => {
      if (interrupt) throw new Error("interruption contrôlée");
    });
    await expect(store.replace("group-a", undefined, snapshot(1))).rejects.toMatchObject({
      code: "INTERRUPTED",
      name: "SnapshotPersistenceError",
    });
    expect(await store.read("group-a")).toBeUndefined();

    interrupt = false;
    await store.replace("group-a", undefined, snapshot(1));
    interrupt = true;
    await expect(store.replace("group-a", 1, snapshot(2))).rejects.toBeInstanceOf(
      SnapshotPersistenceError,
    );
    expect((await store.read("group-a"))?.revision).toBe(1);
  });

  it("détecte un snapshot corrompu avant sa lecture", async () => {
    const store = new MemorySnapshotStore();
    await store.replace("group-a", undefined, snapshot(1));
    store.corruptForTest("group-a");

    await expect(store.read("group-a")).rejects.toMatchObject({
      code: "CORRUPT",
      name: "SnapshotPersistenceError",
    });
  });

  it("refuse un rollback de révision", async () => {
    const store = new MemorySnapshotStore();
    await store.replace("group-a", undefined, snapshot(1));
    await store.replace("group-a", 1, snapshot(2));

    await expect(store.replace("group-a", 2, snapshot(1))).rejects.toMatchObject({
      code: "CONFLICT",
    });
    expect((await store.read("group-a"))?.revision).toBe(2);
  });
});
