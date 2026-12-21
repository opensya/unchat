/**
 * POC-002 — Création d'un groupe MLS
 * Suite : MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
 */
import {
  clientStateDecoder,
  decode,
  getGroupMembers,
  keyPackageDecoder,
  unsafeTestingAuthenticationService,
  type ClientState,
} from "ts-mls";
import { beforeAll, describe, expect, it } from "vitest";

import { BytesKeyedStore } from "../src/memory.js";
import type { MlsKeyPackage } from "../src/mls-engine-impl.js";
import {
  DIRECT_ROOM_MAX_MEMBERS,
  RoomError,
  type MlsEngineAdapterOptions,
  type MlsEngineAdapterSnapshot,
} from "../src/mls-engine-adapter.js";
import {
  KIND_EXTENSION,
  TS_MLS_ENGINE_VERSION,
  TsMlsImpl,
} from "../src/ts-mls/ts-mls-engine-impl.js";
import { TsMlsEngineAdapter } from "../src/ts-mls/ts-mls-engine-adapter.js";
import { RunnerError } from "../src/utils/function-runner.js";

const SUITE_ID = 1; // MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
const MLS_10 = 1;

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

type Store = MlsEngineAdapterOptions["store"];

function memoryStore(options: { failWrites?: () => boolean } = {}) {
  const db = new BytesKeyedStore<MlsEngineAdapterSnapshot>();
  const store: Store = {
    snapshot: {
      read: (groupId) => db.get(groupId),
      write: (snapshot) => {
        if (options.failWrites?.()) throw new Error("écriture refusée (test)");
        db.set(snapshot.groupId, snapshot);
      },
    },
  };
  return { db, store };
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const isAllZero = (bytes: Uint8Array) => bytes.every((b) => b === 0);

/** Les erreurs levées dans la file d'exécution sont enveloppées dans un RunnerError. */
async function roomErrorCode(promise: Promise<unknown>): Promise<string | undefined> {
  try {
    await promise;
  } catch (error) {
    expect(error).toBeInstanceOf(RunnerError);
    const cause = (error as RunnerError).cause;
    expect(cause).toBeInstanceOf(RoomError);
    return (cause as RoomError).code;
  }
  return undefined;
}

function decodeState(snapshot: MlsEngineAdapterSnapshot): ClientState {
  const state = decode(clientStateDecoder, snapshot.state.slice());
  if (!state) throw new Error("état illisible");
  return state;
}

// ---------------------------------------------------------------------------

describe("POC-002 — création d'un groupe MLS", () => {
  let alice: TsMlsImpl;

  beforeAll(async () => {
    alice = await TsMlsImpl.create({
      authService: unsafeTestingAuthenticationService,
      identity: "alice",
    });
  });

  const openRoom = (store: Store) => TsMlsEngineAdapter.open({ impl: alice, store });

  describe("room vide", () => {
    it("n'est pas prête et refuse toute lecture ou opération", async () => {
      const { store, db } = memoryStore();
      const room = await openRoom(store);

      expect(room.isReady).toBe(false);
      expect(room.hasPendingCommit).toBe(false);
      for (const read of [
        () => room.groupId,
        () => room.id,
        () => room.epoch,
        () => room.kind,
        () => room.memberCount,
      ]) {
        expect(read).toThrowError(RoomError);
        try {
          read();
        } catch (error) {
          expect((error as RoomError).code).toBe("NOT_READY");
        }
      }

      expect(await roomErrorCode(room.send({ text: "x" }))).toBe("NOT_READY");
      expect(await roomErrorCode(room.receive(new Uint8Array([1])))).toBe("NOT_READY");
      expect(await roomErrorCode(room.update())).toBe("NOT_READY");
      expect(await roomErrorCode(room.removeMember(1))).toBe("NOT_READY");
      expect(db.size).toBe(0);
    });
  });

  describe("création par défaut", () => {
    let room: TsMlsEngineAdapter;
    let db: BytesKeyedStore<MlsEngineAdapterSnapshot>;

    beforeAll(async () => {
      const made = memoryStore();
      db = made.db;
      room = await openRoom(made.store);
      await room.createGroup();
    });

    it("rend la room prête à l'epoch 0 avec un seul membre", () => {
      expect(room.isReady).toBe(true);
      expect(room.epoch).toBe(0n);
      expect(room.memberCount).toBe(1);
      expect(room.kind).toBe("group");
      expect(room.hasPendingCommit).toBe(false);
    });

    it("génère un identifiant de groupe non vide, cohérent avec l'accesseur base64", () => {
      expect(room.groupId.length).toBeGreaterThan(0);
      expect(Buffer.from(room.id, "base64").equals(Buffer.from(room.groupId))).toBe(true);
    });

    it("renvoie une copie de l'identifiant (aucune mutation possible de l'intérieur)", () => {
      const before = hex(room.groupId);
      room.groupId.fill(0);
      expect(hex(room.groupId)).toBe(before);
    });

    it("persiste exactement un snapshot, cohérent avec la room", () => {
      expect(db.size).toBe(1);
      const snapshot = db.get(room.groupId)!;

      expect(snapshot).toBeDefined();
      expect(snapshot.engine).toEqual({ name: "ts-mls", version: TS_MLS_ENGINE_VERSION });
      expect(snapshot.epoch).toBe(0n);
      expect(snapshot.kind).toBe("group");
      expect(snapshot.memberCount).toBe(1);
      expect(hex(snapshot.groupId)).toBe(hex(room.groupId));
      expect(snapshot.state.length).toBeGreaterThan(0);
      expect(isAllZero(snapshot.state)).toBe(false);
    });

    it("produit un état MLS valide : suite standard, MLS 1.0, epoch 0", () => {
      const state = decodeState(db.get(room.groupId)!);

      expect(state.groupContext.cipherSuite).toBe(SUITE_ID);
      expect(state.groupContext.version).toBe(MLS_10);
      expect(state.groupContext.epoch).toBe(0n);
      expect(hex(state.groupContext.groupId)).toBe(hex(room.groupId));
      expect(state.groupContext.treeHash.length).toBeGreaterThan(0);
      expect(state.groupContext.confirmedTranscriptHash.length).toBeGreaterThanOrEqual(0);
      expect(state.confirmationTag.length).toBeGreaterThan(0);
    });

    it("n'a qu'une feuille dans l'arbre, tenue par le créateur", () => {
      const state = decodeState(db.get(room.groupId)!);
      const members = getGroupMembers(state);

      expect(state.ratchetTree.length).toBe(1);
      expect(members.length).toBe(1);

      const credential = members[0]!.credential as { identity: Uint8Array };
      expect(new TextDecoder().decode(credential.identity)).toBe("alice");
    });

    it("n'a ni proposition en attente ni état inactif", () => {
      const state = decodeState(db.get(room.groupId)!);
      expect(Object.keys(state.unappliedProposals)).toHaveLength(0);
      expect(state.groupActiveState.kind).toBe("active");
    });

    it("porte la nature du groupe dans l'extension 0xf001", () => {
      const state = decodeState(db.get(room.groupId)!);
      const extension = state.groupContext.extensions.find(
        (e) => e.extensionType === KIND_EXTENSION,
      );

      expect(extension).toBeDefined();
      expect(extension!.extensionData).toBeInstanceOf(Uint8Array);
      expect(JSON.parse(new TextDecoder().decode(extension!.extensionData as Uint8Array))).toEqual({
        kind: "group",
      });
    });
  });

  describe("options de création", () => {
    it("respecte l'identifiant fourni et en garde une copie", async () => {
      const { store, db } = memoryStore();
      const room = await openRoom(store);
      const groupId = new TextEncoder().encode("groupe-poc-002");
      const expected = hex(groupId);

      await room.createGroup({ groupId });
      groupId.fill(0); // mutation de l'original après coup

      expect(hex(room.groupId)).toBe(expected);
      expect(db.has(new TextEncoder().encode("groupe-poc-002"))).toBe(true);
      expect(hex(decodeState(db.get(room.groupId)!).groupContext.groupId)).toBe(expected);
    });

    it("crée une conversation directe lisible depuis la room et le snapshot", async () => {
      const { store, db } = memoryStore();
      const room = await openRoom(store);
      await room.createGroup({ kind: "direct" });

      expect(room.kind).toBe("direct");
      expect(db.get(room.groupId)!.kind).toBe("direct");
      expect(DIRECT_ROOM_MAX_MEMBERS).toBe(2);
    });

    it("utilise le KeyPackage fourni (mêmes clés publiques dans la feuille)", async () => {
      const { store, db } = memoryStore();
      const room = await openRoom(store);
      const keyPackage = await alice.generateKeyPackage();
      const expected = decode(keyPackageDecoder, keyPackage.publicPackage.slice())!;

      await room.createGroup({ keyPackage });

      const leaf = getGroupMembers(decodeState(db.get(room.groupId)!))[0]!;
      expect(hex(leaf.signaturePublicKey)).toBe(hex(expected.leafNode.signaturePublicKey));
      expect(hex(leaf.hpkePublicKey)).toBe(hex(expected.leafNode.hpkePublicKey));
    });

    it("ne détruit pas les octets du KeyPackage fourni", async () => {
      const { store } = memoryStore();
      const room = await openRoom(store);
      const keyPackage = await alice.generateKeyPackage();
      const before = { pub: hex(keyPackage.publicPackage), priv: hex(keyPackage.privatePackage) };

      await room.createGroup({ keyPackage });

      expect(hex(keyPackage.publicPackage)).toBe(before.pub);
      expect(hex(keyPackage.privatePackage)).toBe(before.priv);
      expect(isAllZero(keyPackage.privatePackage)).toBe(false);
    });
  });

  describe("indépendance des groupes", () => {
    it("donne des identifiants et des états différents à deux créations", async () => {
      const a = memoryStore();
      const b = memoryStore();
      const roomA = await openRoom(a.store);
      const roomB = await openRoom(b.store);
      await roomA.createGroup();
      await roomB.createGroup();

      expect(hex(roomA.groupId)).not.toBe(hex(roomB.groupId));
      expect(hex(a.db.get(roomA.groupId)!.state)).not.toBe(hex(b.db.get(roomB.groupId)!.state));
    });

    it("peut héberger deux groupes dans un même store sans collision", async () => {
      const { store, db } = memoryStore();
      const room1 = await openRoom(store);
      const room2 = await openRoom(store);
      await room1.createGroup();
      await room2.createGroup();

      expect(db.size).toBe(2);
      expect(db.has(room1.groupId)).toBe(true);
      expect(db.has(room2.groupId)).toBe(true);
    });
  });

  describe("refus et erreurs", () => {
    it("refuse de créer un second groupe dans la même room, sans rien modifier", async () => {
      const { store, db } = memoryStore();
      const room = await openRoom(store);
      await room.createGroup();

      const id = hex(room.groupId);
      const state = hex(db.get(room.groupId)!.state);

      expect(await roomErrorCode(room.createGroup())).toBe("ALREADY_READY");
      expect(hex(room.groupId)).toBe(id);
      expect(db.size).toBe(1);
      expect(hex(db.get(room.groupId)!.state)).toBe(state);
    });

    it("sérialise deux créations concurrentes : une seule réussit", async () => {
      const { store, db } = memoryStore();
      const room = await openRoom(store);

      const results = await Promise.allSettled([room.createGroup(), room.createGroup()]);

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(rejected.reason).toBeInstanceOf(RunnerError);
      expect(((rejected.reason as RunnerError).cause as RoomError).code).toBe("ALREADY_READY");
      expect(db.size).toBe(1);
    });

    it("rejette un KeyPackage public illisible", async () => {
      const { store, db } = memoryStore();
      const room = await openRoom(store);
      const good = await alice.generateKeyPackage();
      const broken: MlsKeyPackage = {
        publicPackage: new Uint8Array([1, 2, 3]),
        privatePackage: good.privatePackage,
      };

      expect(await roomErrorCode(room.createGroup({ keyPackage: broken }))).toBe("INVALID_INPUT");
      expect(room.isReady).toBe(false);
      expect(db.size).toBe(0);
    });

    it("rejette un KeyPackage privé illisible", async () => {
      const { store, db } = memoryStore();
      const room = await openRoom(store);
      const good = await alice.generateKeyPackage();
      const broken: MlsKeyPackage = {
        publicPackage: good.publicPackage,
        privatePackage: new Uint8Array([9, 9]),
      };

      expect(await roomErrorCode(room.createGroup({ keyPackage: broken }))).toBe("INVALID_INPUT");
      expect(room.isReady).toBe(false);
      expect(db.size).toBe(0);
    });

    it("échoue proprement si le store refuse l'écriture, puis permet de réessayer", async () => {
      let fail = true;
      const { store, db } = memoryStore({ failWrites: () => fail });
      const room = await openRoom(store);

      await expect(room.createGroup()).rejects.toBeInstanceOf(RunnerError);
      expect(room.isReady).toBe(false); // la mémoire ne diverge pas du stockage
      expect(db.size).toBe(0);

      fail = false;
      await room.createGroup();
      expect(room.isReady).toBe(true);
      expect(db.size).toBe(1);
    });

    it("refuse un KeyPackage dont les clés privées ne correspondent pas au public", async () => {
      const { store, db } = memoryStore();
      const room = await openRoom(store);
      const one = await alice.generateKeyPackage();
      const two = await alice.generateKeyPackage();
      const mismatched: MlsKeyPackage = {
        publicPackage: one.publicPackage,
        privatePackage: two.privatePackage,
      };

      // Un groupe construit avec des clés incohérentes serait inutilisable (signatures invalides).
      let created = true;
      try {
        await room.createGroup({ keyPackage: mismatched });
      } catch {
        created = false;
      }
      expect(created, "createGroup accepte un KeyPackage incohérent").toBe(false);
      expect(room.isReady).toBe(false);
      expect(db.size).toBe(0);
    });
  });
});
