/**
 * POC-004 — Traitement d'un Welcome
 * Suite : MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
 *
 * Bob était hors ligne : il se reconnecte, récupère le Welcome produit par Alice
 * (POC-003) et rejoint le groupe avec le KeyPackage qu'il avait publié.
 */
import {
  clientStateDecoder,
  decode,
  encode,
  keyPackageDecoder,
  privateKeyPackageDecoder,
  privateKeyPackageEncoder,
  unsafeTestingAuthenticationService,
  type AuthenticationService,
  type ClientState,
} from "ts-mls";
import { beforeAll, describe, expect, it } from "vitest";

import type { MlsKeyPackage } from "../src/mls-engine-impl.js";
import { BytesKeyedStore } from "../src/memory.js";
import {
  RoomError,
  type MlsEngineAdapterOptions,
  type MlsEngineAdapterSnapshot,
  type RoomKind,
} from "../src/mls-engine-adapter.js";
import {
  KIND_EXTENSION,
  TS_MLS_ENGINE_VERSION,
  TsMlsImpl,
} from "../src/ts-mls/ts-mls-engine-impl.js";
import { TsMlsEngineAdapter } from "../src/ts-mls/ts-mls-engine-adapter.js";
import { RunnerError } from "../src/utils/function-runner.js";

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

function decodeState(snapshot: MlsEngineAdapterSnapshot): ClientState {
  const state = decode(clientStateDecoder, snapshot.state.slice());
  if (!state) throw new Error("état illisible");
  return state;
}

const identitiesOf = (state: ClientState) =>
  state.ratchetTree
    .filter((node) => node?.nodeType === 1)
    .map((node) =>
      new TextDecoder().decode(
        (node as { leaf: { credential: { identity: Uint8Array } } }).leaf.credential.identity,
      ),
    );

const epochAuthenticator = (state: ClientState) => hex(state.keySchedule.epochAuthenticator);

function runnerCause(error: unknown): unknown {
  expect(error).toBeInstanceOf(RunnerError);
  return (error as RunnerError).cause;
}

// ---------------------------------------------------------------------------

describe("POC-004 — traitement d'un Welcome", () => {
  const auth = unsafeTestingAuthenticationService;
  let alice: TsMlsImpl;
  let bob: TsMlsImpl;
  let carol: TsMlsImpl;

  beforeAll(async () => {
    alice = await TsMlsImpl.create({ authService: auth, identity: "alice" });
    bob = await TsMlsImpl.create({ authService: auth, identity: "bob" });
    carol = await TsMlsImpl.create({ authService: auth, identity: "carol" });
  });

  /** Alice crée un groupe et ajoute `members` ; les KeyPackages sont ceux publiés par chacun. */
  async function aliceAdds(members: { impl: TsMlsImpl }[], options: { kind?: RoomKind } = {}) {
    const { db, store } = memoryStore();
    const room = await TsMlsEngineAdapter.open({ impl: alice, store });
    await room.createGroup({ kind: options.kind });

    const keyPackages = await Promise.all(members.map((m) => m.impl.generateKeyPackage()));
    const { welcome } = await room.addMembers(keyPackages.map((k) => k.publicPackage));
    await room.confirm();

    return { room, db, welcome: welcome!, keyPackages };
  }

  async function openRoom(impl: TsMlsImpl, options: { failWrites?: () => boolean } = {}) {
    const { db, store } = memoryStore(options);
    return { room: await TsMlsEngineAdapter.open({ impl, store }), db };
  }

  /** Un join refusé ne doit ni rendre la room prête ni rien persister. */
  async function expectJoinRejected(
    impl: TsMlsImpl,
    input: { welcome: Uint8Array; keyPackage: MlsKeyPackage },
  ): Promise<unknown> {
    const { room, db } = await openRoom(impl);
    const error = await room.joinGroup(input).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error, "joinGroup aurait dû échouer").toBeDefined();
    const cause = runnerCause(error);

    expect(room.isReady).toBe(false);
    expect(db.size).toBe(0);
    return cause;
  }

  // -------------------------------------------------------------------------

  describe("Bob rejoint après son ajout hors ligne", () => {
    let aliceRoom: TsMlsEngineAdapter;
    let aliceDb: BytesKeyedStore<MlsEngineAdapterSnapshot>;
    let bobKp: MlsKeyPackage;
    let welcome: Uint8Array;
    let bobRoom: TsMlsEngineAdapter;
    let bobDb: BytesKeyedStore<MlsEngineAdapterSnapshot>;
    let inputs: { welcome: string; pub: string; priv: string };

    beforeAll(async () => {
      const added = await aliceAdds([{ impl: bob }]);
      aliceRoom = added.room;
      aliceDb = added.db;
      welcome = added.welcome;
      bobKp = added.keyPackages[0]!;
      inputs = {
        welcome: hex(welcome),
        pub: hex(bobKp.publicPackage),
        priv: hex(bobKp.privatePackage),
      };

      ({ room: bobRoom, db: bobDb } = await openRoom(bob));
      await bobRoom.joinGroup({ welcome, keyPackage: bobKp });
    });

    it("rend la room prête à l'epoch du Welcome, avec les deux membres", () => {
      expect(bobRoom.isReady).toBe(true);
      expect(bobRoom.epoch).toBe(1n);
      expect(bobRoom.memberCount).toBe(2);
      expect(bobRoom.kind).toBe("group");
      expect(bobRoom.hasPendingCommit).toBe(false);
    });

    it("rejoint le même groupe qu'Alice", () => {
      expect(hex(bobRoom.groupId)).toBe(hex(aliceRoom.groupId));
      expect(bobRoom.id).toBe(aliceRoom.id);
    });

    it("persiste exactement un snapshot cohérent", () => {
      expect(bobDb.size).toBe(1);
      const snapshot = bobDb.get(bobRoom.groupId)!;

      expect(snapshot.engine).toEqual({ name: "ts-mls", version: TS_MLS_ENGINE_VERSION });
      expect(snapshot.epoch).toBe(1n);
      expect(snapshot.memberCount).toBe(2);
      expect(snapshot.kind).toBe("group");
      expect(hex(snapshot.groupId)).toBe(hex(bobRoom.groupId));
      expect(snapshot.state.length).toBeGreaterThan(0);
      expect(isAllZero(snapshot.state)).toBe(false);
    });

    it("partage avec Alice exactement le même état de groupe", () => {
      const a = decodeState(aliceDb.get(aliceRoom.groupId)!);
      const b = decodeState(bobDb.get(bobRoom.groupId)!);

      expect(b.groupContext.epoch).toBe(a.groupContext.epoch);
      expect(hex(b.groupContext.treeHash)).toBe(hex(a.groupContext.treeHash));
      expect(hex(b.groupContext.confirmedTranscriptHash)).toBe(
        hex(a.groupContext.confirmedTranscriptHash),
      );
      expect(hex(b.confirmationTag)).toBe(hex(a.confirmationTag));
      // Secret dérivé de l'ensemble du key schedule : égal seulement si tout concorde.
      expect(epochAuthenticator(b)).toBe(epochAuthenticator(a));
      expect(identitiesOf(b)).toEqual(["alice", "bob"]);
    });

    it("garde ses propres secrets, distincts de ceux d'Alice", () => {
      const a = decodeState(aliceDb.get(aliceRoom.groupId)!);
      const b = decodeState(bobDb.get(bobRoom.groupId)!);
      const bobPrivate = decode(privateKeyPackageDecoder, bobKp.privatePackage.slice())!;

      expect(hex(b.signaturePrivateKey)).toBe(hex(bobPrivate.signaturePrivateKey));
      expect(hex(b.signaturePrivateKey)).not.toBe(hex(a.signaturePrivateKey));
      expect(hex(bobDb.get(bobRoom.groupId)!.state)).not.toBe(
        hex(aliceDb.get(aliceRoom.groupId)!.state),
      );
    });

    it("signe avec la clé privée qui correspond à sa feuille dans l'arbre", async () => {
      const state = decodeState(bobDb.get(bobRoom.groupId)!);
      const bobPublic = decode(keyPackageDecoder, bobKp.publicPackage.slice())!;
      const message = new TextEncoder().encode("poc-004");

      const signature = await bob.impl.signature.sign(state.signaturePrivateKey, message);
      expect(
        await bob.impl.signature.verify(bobPublic.leafNode.signaturePublicKey, message, signature),
      ).toBe(true);
    });

    it("ne modifie ni le Welcome ni le KeyPackage fournis", () => {
      expect(hex(welcome)).toBe(inputs.welcome);
      expect(hex(bobKp.publicPackage)).toBe(inputs.pub);
      expect(hex(bobKp.privatePackage)).toBe(inputs.priv);
      expect(isAllZero(bobKp.privatePackage)).toBe(false);
    });

    it("peut échanger des messages dans les deux sens (clés de groupe concordantes)", async () => {
      const toBob = await aliceRoom.send({ text: "bienvenue Bob" });
      expect((await bobRoom.receive(toBob)).content).toEqual({ text: "bienvenue Bob" });

      const toAlice = await bobRoom.send({ text: "merci Alice" });
      expect((await aliceRoom.receive(toAlice)).content).toEqual({ text: "merci Alice" });
    });
  });

  // -------------------------------------------------------------------------

  describe("variantes d'ajout", () => {
    it("conserve la nature « direct » du groupe", async () => {
      const { welcome, keyPackages } = await aliceAdds([{ impl: bob }], { kind: "direct" });
      const { room, db } = await openRoom(bob);

      await room.joinGroup({ welcome, keyPackage: keyPackages[0]! });

      expect(room.kind).toBe("direct");
      expect(db.get(room.groupId)!.kind).toBe("direct");
      const extension = decodeState(db.get(room.groupId)!).groupContext.extensions.find(
        (e) => e.extensionType === KIND_EXTENSION,
      );
      expect(extension).toBeDefined();
    });

    it("permet à Bob et Carol de rejoindre avec un même Welcome", async () => {
      const {
        welcome,
        keyPackages,
        room: aliceRoom,
        db: aliceDb,
      } = await aliceAdds([{ impl: bob }, { impl: carol }]);
      const b = await openRoom(bob);
      const c = await openRoom(carol);

      await b.room.joinGroup({ welcome, keyPackage: keyPackages[0]! });
      await c.room.joinGroup({ welcome, keyPackage: keyPackages[1]! });

      const states = [
        decodeState(aliceDb.get(aliceRoom.groupId)!),
        decodeState(b.db.get(b.room.groupId)!),
        decodeState(c.db.get(c.room.groupId)!),
      ];
      expect(b.room.memberCount).toBe(3);
      expect(c.room.memberCount).toBe(3);
      expect(new Set(states.map(epochAuthenticator)).size).toBe(1);
      expect(states.every((s) => identitiesOf(s).join() === "alice,bob,carol")).toBe(true);
    });

    it("rejoint à l'epoch du Welcome même si Alice a déjà avancé", async () => {
      const { room: aliceRoom, welcome, keyPackages } = await aliceAdds([{ impl: bob }]);
      await aliceRoom.addMembers((await carol.generateKeyPackage()).publicPackage);
      await aliceRoom.confirm();
      expect(aliceRoom.epoch).toBe(2n);

      const { room: bobRoom } = await openRoom(bob);
      await bobRoom.joinGroup({ welcome, keyPackage: keyPackages[0]! });

      // Bob est en retard d'un epoch : il devra rattraper le commit (voir POC-009).
      expect(bobRoom.epoch).toBe(1n);
      expect(bobRoom.memberCount).toBe(2);
    });
  });

  // -------------------------------------------------------------------------

  describe("Welcome ou KeyPackage refusés (rien ne doit être persisté)", () => {
    let welcome: Uint8Array;
    let bobKp: MlsKeyPackage;
    let aliceRoom: TsMlsEngineAdapter;

    beforeAll(async () => {
      const added = await aliceAdds([{ impl: bob }]);
      welcome = added.welcome;
      bobKp = added.keyPackages[0]!;
      aliceRoom = added.room;
    });

    it("refuse un Welcome destiné à un autre membre", async () => {
      const carolKp = await carol.generateKeyPackage();

      const cause = await expectJoinRejected(carol, { welcome, keyPackage: carolKp });
      expect(cause).toBeInstanceOf(Error);
    });

    it("refuse un autre KeyPackage de la même identité (celui du Welcome est exigé)", async () => {
      const otherBobKp = await bob.generateKeyPackage();

      const cause = await expectJoinRejected(bob, { welcome, keyPackage: otherBobKp });
      expect(cause).toBeInstanceOf(Error);
    });

    it.each([
      ["au début (référence du destinataire)", () => 12],
      ["au milieu (secrets chiffrés)", (length: number) => Math.floor(length / 2)],
      ["à la fin (GroupInfo chiffré)", (length: number) => length - 1],
    ])("refuse un Welcome altéré %s", async (_label, position) => {
      const tampered = welcome.slice();
      tampered[position(tampered.length)]! ^= 1;

      const cause = await expectJoinRejected(bob, { welcome: tampered, keyPackage: bobKp });
      expect(cause).toBeInstanceOf(Error);
    });

    it("refuse un Welcome illisible ou tronqué", async () => {
      for (const broken of [new Uint8Array([1, 2, 3]), welcome.slice(0, 40)]) {
        const cause = await expectJoinRejected(bob, { welcome: broken, keyPackage: bobKp });
        expect(cause).toBeInstanceOf(RoomError);
        expect((cause as RoomError).code).toBe("INVALID_INPUT");
      }
    });

    it("refuse un message MLS qui n'est pas un Welcome", async () => {
      const { room: other } = await openRoom(alice);
      await other.createGroup();
      const { commit } = await other.update();

      const cause = await expectJoinRejected(bob, { welcome: commit, keyPackage: bobKp });
      expect(cause).toBeInstanceOf(RoomError);
      expect((cause as RoomError).code).toBe("INVALID_INPUT");
    });

    it("refuse un KeyPackage public ou privé illisible", async () => {
      for (const keyPackage of [
        { publicPackage: new Uint8Array([1, 2, 3]), privatePackage: bobKp.privatePackage },
        { publicPackage: bobKp.publicPackage, privatePackage: new Uint8Array([9, 9]) },
      ]) {
        const cause = await expectJoinRejected(bob, { welcome, keyPackage });
        expect(cause).toBeInstanceOf(RoomError);
        expect((cause as RoomError).code).toBe("INVALID_INPUT");
      }
    });

    it("refuse de rejoindre avec une autre suite cryptographique", async () => {
      const p256 = await TsMlsImpl.create({
        cipherSuite: "MLS_128_DHKEMP256_AES128GCM_SHA256_P256",
        authService: auth,
        identity: "bob",
      });

      const cause = await expectJoinRejected(p256, {
        welcome,
        keyPackage: await p256.generateKeyPackage(),
      });
      expect(cause).toBeInstanceOf(Error);
    });

    it("refuse un groupe dont un credential n'est pas validé par le service d'authentification", async () => {
      const refusesAlice: AuthenticationService = {
        batchSize: 1,
        validateCredentialBatch: async (batches) => {
          for (const batch of batches) {
            for (const item of batch) {
              const identity = (item.credential as { identity?: Uint8Array }).identity;
              if (identity && new TextDecoder().decode(identity) === "alice") {
                return { kind: "error", error: "identité refusée" };
              }
            }
          }
          return { kind: "ok" };
        },
      };
      const strictBob = await TsMlsImpl.create({ authService: refusesAlice, identity: "bob" });
      const added = await aliceAdds([{ impl: strictBob }]);

      const cause = await expectJoinRejected(strictBob, {
        welcome: added.welcome,
        keyPackage: added.keyPackages[0]!,
      });
      expect(cause).toBeInstanceOf(Error);
    });

    it("refuse des clés privées HPKE de feuille qui ne correspondent pas au KeyPackage", async () => {
      const other = await bob.generateKeyPackage();
      const mine = decode(privateKeyPackageDecoder, bobKp.privatePackage.slice())!;
      const theirs = decode(privateKeyPackageDecoder, other.privatePackage.slice())!;
      const mixed = encode(privateKeyPackageEncoder, {
        initPrivateKey: mine.initPrivateKey,
        hpkePrivateKey: theirs.hpkePrivateKey,
        signaturePrivateKey: mine.signaturePrivateKey,
      });

      const cause = await expectJoinRejected(bob, {
        welcome,
        keyPackage: { publicPackage: bobKp.publicPackage, privatePackage: mixed },
      });
      expect(cause).toBeInstanceOf(RoomError);
      expect((cause as RoomError).code).toBe("INVALID_INPUT");
    });

    it("refuse une clé privée de signature qui ne correspond pas au KeyPackage", async () => {
      const other = await bob.generateKeyPackage();
      const mine = decode(privateKeyPackageDecoder, bobKp.privatePackage.slice())!;
      const theirs = decode(privateKeyPackageDecoder, other.privatePackage.slice())!;
      const mixed = encode(privateKeyPackageEncoder, {
        initPrivateKey: mine.initPrivateKey,
        hpkePrivateKey: mine.hpkePrivateKey,
        signaturePrivateKey: theirs.signaturePrivateKey,
      });

      const cause = await expectJoinRejected(bob, {
        welcome,
        keyPackage: { publicPackage: bobKp.publicPackage, privatePackage: mixed },
      });
      expect(cause).toBeInstanceOf(RoomError);
      expect((cause as RoomError).code).toBe("INVALID_INPUT");
    });

    it("permet de rejoindre normalement après des tentatives refusées", async () => {
      const { room, db } = await openRoom(bob);
      await expect(
        room.joinGroup({ welcome: new Uint8Array([1]), keyPackage: bobKp }),
      ).rejects.toBeInstanceOf(RunnerError);
      expect(room.isReady).toBe(false);

      await room.joinGroup({ welcome, keyPackage: bobKp });

      expect(room.isReady).toBe(true);
      expect(db.size).toBe(1);
      expect(hex(room.groupId)).toBe(hex(aliceRoom.groupId));
    });
  });

  // -------------------------------------------------------------------------

  describe("robustesse", () => {
    it("refuse de rejoindre deux fois dans la même room, sans rien modifier", async () => {
      const { welcome, keyPackages } = await aliceAdds([{ impl: bob }]);
      const { room, db } = await openRoom(bob);
      await room.joinGroup({ welcome, keyPackage: keyPackages[0]! });
      const before = hex(db.get(room.groupId)!.state);

      const error = await room.joinGroup({ welcome, keyPackage: keyPackages[0]! }).then(
        () => undefined,
        (e: unknown) => e,
      );

      expect((runnerCause(error) as RoomError).code).toBe("ALREADY_READY");
      expect(db.size).toBe(1);
      expect(hex(db.get(room.groupId)!.state)).toBe(before);
    });

    it("sérialise deux jonctions concurrentes : une seule réussit", async () => {
      const { welcome, keyPackages } = await aliceAdds([{ impl: bob }]);
      const { room, db } = await openRoom(bob);

      const results = await Promise.allSettled([
        room.joinGroup({ welcome, keyPackage: keyPackages[0]! }),
        room.joinGroup({ welcome, keyPackage: keyPackages[0]! }),
      ]);

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(((rejected.reason as RunnerError).cause as RoomError).code).toBe("ALREADY_READY");
      expect(db.size).toBe(1);
    });

    it("n'expose pas la room si le store refuse l'écriture, puis permet de réessayer", async () => {
      const { welcome, keyPackages } = await aliceAdds([{ impl: bob }]);
      let fail = true;
      const { room, db } = await openRoom(bob, { failWrites: () => fail });

      await expect(room.joinGroup({ welcome, keyPackage: keyPackages[0]! })).rejects.toBeInstanceOf(
        RunnerError,
      );
      expect(room.isReady).toBe(false);
      expect(db.size).toBe(0);

      fail = false;
      await room.joinGroup({ welcome, keyPackage: keyPackages[0]! });
      expect(room.isReady).toBe(true);
      expect(db.size).toBe(1);
    });

    it.todo(
      "refuser le rejeu d'un Welcome avec un KeyPackage déjà consommé (responsabilité du KeyStore, à spécifier)",
    );
  });
});
