/**
 * POC-003 — Ajout d'un membre hors ligne
 * Suite : MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
 *
 * « Hors ligne » : Bob a publié un KeyPackage puis disparaît. Alice n'a besoin que des
 * octets PUBLICS de ce KeyPackage pour l'ajouter ; aucune opération n'est faite côté Bob.
 */
import {
  clientStateDecoder,
  CryptoVerificationError,
  decode,
  defaultCapabilities,
  defaultCredentialTypes,
  encode,
  generateKeyPackage,
  getGroupMembers,
  keyPackageDecoder,
  keyPackageEncoder,
  makeKeyPackageRef,
  mlsMessageDecoder,
  privateKeyPackageDecoder,
  unsafeTestingAuthenticationService,
  ValidationError,
  wireformats,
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
import { TsMlsImpl } from "../src/ts-mls/ts-mls-engine-impl.js";
import { TsMlsEngineAdapter } from "../src/ts-mls/ts-mls-engine-adapter.js";
import { RunnerError } from "../src/utils/function-runner.js";

const SUITE_ID = 1; // MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519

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
const contains = (haystack: Uint8Array, needle: Uint8Array) =>
  Buffer.from(haystack).includes(Buffer.from(needle));

function decodeState(snapshot: MlsEngineAdapterSnapshot): ClientState {
  const state = decode(clientStateDecoder, snapshot.state.slice());
  if (!state) throw new Error("état illisible");
  return state;
}

function identitiesOf(snapshot: MlsEngineAdapterSnapshot): string[] {
  return getGroupMembers(decodeState(snapshot)).map((leaf) =>
    new TextDecoder().decode((leaf.credential as { identity: Uint8Array }).identity),
  );
}

function runnerCause(error: unknown): unknown {
  expect(error).toBeInstanceOf(RunnerError);
  return (error as RunnerError).cause;
}

/** Les erreurs levées dans la file d'exécution sont enveloppées dans un RunnerError. */
async function roomErrorCode(promise: Promise<unknown>): Promise<string | undefined> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  if (error === undefined) return undefined;
  const cause = runnerCause(error);
  expect(cause).toBeInstanceOf(RoomError);
  return (cause as RoomError).code;
}

// ---------------------------------------------------------------------------

describe("POC-003 — ajout d'un membre hors ligne", () => {
  let alice: TsMlsImpl;
  let bob: TsMlsImpl;
  let carol: TsMlsImpl;

  beforeAll(async () => {
    const auth = unsafeTestingAuthenticationService;
    alice = await TsMlsImpl.create({ authService: auth, identity: "alice" });
    bob = await TsMlsImpl.create({ authService: auth, identity: "bob" });
    carol = await TsMlsImpl.create({ authService: auth, identity: "carol" });
  });

  async function aliceRoom(options: { kind?: RoomKind; failWrites?: () => boolean } = {}) {
    const { db, store } = memoryStore({ failWrites: options.failWrites });
    const room = await TsMlsEngineAdapter.open({ impl: alice, store });
    await room.createGroup({ kind: options.kind });
    return { room, db };
  }

  /** Tente un ajout qui doit échouer, et vérifie que rien n'a bougé. */
  async function expectAddRejected(
    room: TsMlsEngineAdapter,
    db: BytesKeyedStore<MlsEngineAdapterSnapshot>,
    keyPackages: Uint8Array | Uint8Array[],
  ): Promise<unknown> {
    const before = {
      epoch: room.epoch,
      members: room.memberCount,
      state: hex(db.get(room.groupId)!.state),
    };

    const error = await room.addMembers(keyPackages).then(
      () => undefined,
      (e: unknown) => e,
    );
    expect(error, "addMembers aurait dû échouer").toBeDefined();
    const cause = runnerCause(error);

    expect(room.hasPendingCommit).toBe(false);
    expect(room.epoch).toBe(before.epoch);
    expect(room.memberCount).toBe(before.members);
    expect(hex(db.get(room.groupId)!.state)).toBe(before.state);
    return cause;
  }

  // -------------------------------------------------------------------------

  describe("ajout de Bob hors ligne", () => {
    let room: TsMlsEngineAdapter;
    let db: BytesKeyedStore<MlsEngineAdapterSnapshot>;
    let bobKp: MlsKeyPackage;
    let aliceStateBefore: string;
    let result: { commit: Uint8Array; welcome?: Uint8Array };
    let publicBytesBefore: string;

    beforeAll(async () => {
      ({ room, db } = await aliceRoom());
      bobKp = await bob.generateKeyPackage();
      aliceStateBefore = hex(db.get(room.groupId)!.state);

      // Alice ne reçoit QUE la partie publique : Bob n'est pas sollicité.
      const publicOnly = bobKp.publicPackage.slice();
      publicBytesBefore = hex(publicOnly);
      result = await room.addMembers(publicOnly);
      expect(hex(publicOnly)).toBe(publicBytesBefore);
    });

    it("produit un commit chiffré et un Welcome", () => {
      expect(result.commit.length).toBeGreaterThan(0);
      expect(result.welcome).toBeDefined();
      expect(result.welcome!.length).toBeGreaterThan(0);

      const commit = decode(mlsMessageDecoder, result.commit.slice())!;
      expect(commit.wireformat).toBe(wireformats.mls_private_message);

      const welcome = decode(mlsMessageDecoder, result.welcome!.slice())!;
      expect(welcome.wireformat).toBe(wireformats.mls_welcome);
    });

    it("adresse le Welcome à Bob uniquement, avec la suite standard", async () => {
      const message = decode(mlsMessageDecoder, result.welcome!.slice())! as unknown as {
        welcome: { cipherSuite: number; secrets: { newMember: Uint8Array }[] };
      };
      const bobPublic = decode(keyPackageDecoder, bobKp.publicPackage.slice())!;
      const bobRef = await makeKeyPackageRef(bobPublic, alice.impl.hash);

      expect(message.welcome.cipherSuite).toBe(SUITE_ID);
      expect(message.welcome.secrets).toHaveLength(1);
      expect(hex(message.welcome.secrets[0]!.newMember)).toBe(hex(bobRef));
    });

    it("ne divulgue aucune clé privée de Bob ni d'Alice dans le commit ou le Welcome", () => {
      const bobPrivate = decode(privateKeyPackageDecoder, bobKp.privatePackage.slice())!;
      const alicePrivate = decodeState(db.get(room.groupId)!).signaturePrivateKey;

      for (const bytes of [result.commit, result.welcome!]) {
        expect(contains(bytes, bobPrivate.initPrivateKey)).toBe(false);
        expect(contains(bytes, bobPrivate.hpkePrivateKey)).toBe(false);
        expect(contains(bytes, bobPrivate.signaturePrivateKey)).toBe(false);
        expect(contains(bytes, alicePrivate)).toBe(false);
      }
    });

    it("laisse le commit en attente, sans changer d'epoch ni persister", () => {
      expect(room.hasPendingCommit).toBe(true);
      expect(room.epoch).toBe(0n);
      expect(room.memberCount).toBe(1);

      // Le commit en attente n'existe qu'en mémoire : le store garde l'epoch 0 intact.
      const stored = db.get(room.groupId)!;
      expect(stored.epoch).toBe(0n);
      expect(stored.memberCount).toBe(1);
      expect(hex(stored.state)).toBe(aliceStateBefore);
    });

    it("bloque toute autre opération tant que le commit est en attente", async () => {
      expect(await roomErrorCode(room.send({ text: "x" }))).toBe("COMMIT_PENDING");
      expect(await roomErrorCode(room.receive(new Uint8Array([1])))).toBe("COMMIT_PENDING");
      expect(await roomErrorCode(room.update())).toBe("COMMIT_PENDING");
      expect(await roomErrorCode(room.removeMember(1))).toBe("COMMIT_PENDING");
      expect(
        await roomErrorCode(room.addMembers((await carol.generateKeyPackage()).publicPackage)),
      ).toBe("COMMIT_PENDING");
      expect(room.hasPendingCommit).toBe(true);
    });

    it("passe à l'epoch 1 avec deux membres après confirm()", async () => {
      await room.confirm();

      expect(room.hasPendingCommit).toBe(false);
      expect(room.epoch).toBe(1n);
      expect(room.memberCount).toBe(2);

      const stored = db.get(room.groupId)!;
      expect(stored.epoch).toBe(1n);
      expect(stored.memberCount).toBe(2);
      expect(isAllZero(stored.state)).toBe(false);
      expect(hex(stored.state)).not.toBe(aliceStateBefore);
    });

    it("inscrit Bob dans l'arbre avec les clés de son KeyPackage", () => {
      const state = decodeState(db.get(room.groupId)!);
      const members = getGroupMembers(state);
      const bobPublic = decode(keyPackageDecoder, bobKp.publicPackage.slice())!;

      expect(state.groupContext.epoch).toBe(1n);
      expect(identitiesOf(db.get(room.groupId)!)).toEqual(["alice", "bob"]);

      const bobLeaf = members[1]!;
      expect(hex(bobLeaf.signaturePublicKey)).toBe(hex(bobPublic.leafNode.signaturePublicKey));
      expect(hex(bobLeaf.hpkePublicKey)).toBe(hex(bobPublic.leafNode.hpkePublicKey));
    });

    it("permet à Alice de continuer à écrire pendant que Bob est hors ligne", async () => {
      const first = await room.send({ text: "tu es là ?" });
      const second = await room.send({ text: "tu es là ?" });

      expect(first.length).toBeGreaterThan(0);
      expect(hex(first)).not.toBe(hex(second)); // chiffrements distincts d'un même clair
      expect(room.epoch).toBe(1n);
    });

    it("n'a pas modifié ni effacé le KeyPackage de Bob", () => {
      expect(isAllZero(bobKp.privatePackage)).toBe(false);
      expect(hex(bobKp.publicPackage)).toBe(publicBytesBefore);
    });
  });

  // -------------------------------------------------------------------------

  describe("refus du commit par le serveur", () => {
    it("revient à l'epoch 0 sans Bob, puis permet de le rajouter avec le même KeyPackage", async () => {
      const { room, db } = await aliceRoom();
      const bobKp = await bob.generateKeyPackage();
      const before = hex(db.get(room.groupId)!.state);

      await room.addMembers(bobKp.publicPackage);
      await room.reject();

      expect(room.hasPendingCommit).toBe(false);
      expect(room.epoch).toBe(0n);
      expect(room.memberCount).toBe(1);

      const stored = db.get(room.groupId)!;
      expect(stored.epoch).toBe(0n);
      expect(identitiesOf(stored)).toEqual(["alice"]);
      expect(isAllZero(stored.state)).toBe(false);
      // Le ratchet d'émission a avancé : l'état de repli est différent de l'état initial.
      expect(hex(stored.state)).not.toBe(before);

      // Le KeyPackage de Bob n'a pas été consommé par un commit refusé.
      await room.addMembers(bobKp.publicPackage);
      await room.confirm();
      expect(room.epoch).toBe(1n);
      expect(identitiesOf(db.get(room.groupId)!)).toEqual(["alice", "bob"]);
    });

    it("refuse confirm() et reject() sans commit en attente", async () => {
      const { room } = await aliceRoom();

      expect(await roomErrorCode(room.confirm())).toBe("NO_PENDING_COMMIT");
      expect(await roomErrorCode(room.reject())).toBe("NO_PENDING_COMMIT");
    });
  });

  // -------------------------------------------------------------------------

  describe("ajout de plusieurs membres", () => {
    it("ajoute Bob et Carol en un seul commit : un epoch, un Welcome, deux destinataires", async () => {
      const { room, db } = await aliceRoom();
      const bobKp = await bob.generateKeyPackage();
      const carolKp = await carol.generateKeyPackage();

      const { welcome } = await room.addMembers([bobKp.publicPackage, carolKp.publicPackage]);
      await room.confirm();

      expect(room.epoch).toBe(1n);
      expect(room.memberCount).toBe(3);
      expect(identitiesOf(db.get(room.groupId)!)).toEqual(["alice", "bob", "carol"]);

      const message = decode(mlsMessageDecoder, welcome!.slice())! as unknown as {
        welcome: { secrets: { newMember: Uint8Array }[] };
      };
      const refs = await Promise.all(
        [bobKp, carolKp].map(async (kp) =>
          hex(
            await makeKeyPackageRef(
              decode(keyPackageDecoder, kp.publicPackage.slice())!,
              alice.impl.hash,
            ),
          ),
        ),
      );
      expect(message.welcome.secrets.map((s) => hex(s.newMember)).sort()).toEqual(refs.sort());
    });

    it("ajoute successivement Bob puis Carol : un epoch par commit", async () => {
      const { room, db } = await aliceRoom();

      await room.addMembers((await bob.generateKeyPackage()).publicPackage);
      await room.confirm();
      await room.addMembers((await carol.generateKeyPackage()).publicPackage);
      await room.confirm();

      expect(room.epoch).toBe(2n);
      expect(identitiesOf(db.get(room.groupId)!)).toEqual(["alice", "bob", "carol"]);
    });
  });

  // -------------------------------------------------------------------------

  describe("conversation directe", () => {
    it("accepte un second membre", async () => {
      const { room } = await aliceRoom({ kind: "direct" });

      await room.addMembers((await bob.generateKeyPackage()).publicPackage);
      await room.confirm();

      expect(room.memberCount).toBe(2);
      expect(room.kind).toBe("direct");
    });

    it("refuse un troisième membre, sans commit en attente", async () => {
      const { room, db } = await aliceRoom({ kind: "direct" });
      await room.addMembers((await bob.generateKeyPackage()).publicPackage);
      await room.confirm();
      const before = hex(db.get(room.groupId)!.state);

      expect(
        await roomErrorCode(room.addMembers((await carol.generateKeyPackage()).publicPackage)),
      ).toBe("POLICY_VIOLATION");
      expect(room.hasPendingCommit).toBe(false);
      expect(room.memberCount).toBe(2);
      expect(hex(db.get(room.groupId)!.state)).toBe(before);
    });

    it("refuse d'ajouter deux membres d'un coup", async () => {
      const { room } = await aliceRoom({ kind: "direct" });
      const keyPackages = [
        (await bob.generateKeyPackage()).publicPackage,
        (await carol.generateKeyPackage()).publicPackage,
      ];

      expect(await roomErrorCode(room.addMembers(keyPackages))).toBe("POLICY_VIOLATION");
      expect(room.hasPendingCommit).toBe(false);
      expect(room.memberCount).toBe(1);
    });
  });

  // -------------------------------------------------------------------------

  describe("KeyPackages refusés (aucun état ne doit changer)", () => {
    it("refuse une liste vide", async () => {
      const { room, db } = await aliceRoom();
      const before = hex(db.get(room.groupId)!.state);

      expect(await roomErrorCode(room.addMembers([]))).toBe("INVALID_INPUT");
      expect(room.hasPendingCommit).toBe(false);
      expect(hex(db.get(room.groupId)!.state)).toBe(before);
    });

    it("refuse un KeyPackage illisible", async () => {
      const { room, db } = await aliceRoom();

      const cause = await expectAddRejected(room, db, new Uint8Array([1, 2, 3]));
      expect(cause).toBeInstanceOf(RoomError);
      expect((cause as RoomError).code).toBe("INVALID_INPUT");
    });

    it("refuse un KeyPackage dont la signature est altérée", async () => {
      const { room, db } = await aliceRoom();
      const tampered = (await bob.generateKeyPackage()).publicPackage.slice();
      tampered[tampered.length - 1]! ^= 1;

      const cause = await expectAddRejected(room, db, tampered);
      expect(cause).toBeInstanceOf(CryptoVerificationError);
    });

    it("refuse un KeyPackage expiré", async () => {
      const { room, db } = await aliceRoom();
      const expired = await generateKeyPackage({
        credential: {
          credentialType: defaultCredentialTypes.basic,
          identity: new TextEncoder().encode("eve"),
        },
        cipherSuite: alice.impl,
        capabilities: defaultCapabilities(),
        lifetime: { notBefore: 1000n, notAfter: 2000n },
      });

      const cause = await expectAddRejected(
        room,
        db,
        encode(keyPackageEncoder, expired.publicPackage),
      );
      expect(cause).toBeInstanceOf(ValidationError);
    });

    it("refuse un KeyPackage d'une autre suite cryptographique", async () => {
      const { room, db } = await aliceRoom();
      const p256 = await TsMlsImpl.create({
        cipherSuite: "MLS_128_DHKEMP256_AES128GCM_SHA256_P256",
        authService: unsafeTestingAuthenticationService,
        identity: "dave",
      });

      const cause = await expectAddRejected(
        room,
        db,
        (await p256.generateKeyPackage()).publicPackage,
      );
      expect(cause).toBeInstanceOf(ValidationError);
    });

    it("refuse le même KeyPackage deux fois dans un commit", async () => {
      const { room, db } = await aliceRoom();
      const { publicPackage } = await bob.generateKeyPackage();

      const cause = await expectAddRejected(room, db, [publicPackage, publicPackage.slice()]);
      expect(cause).toBeInstanceOf(ValidationError);
    });

    it("refuse de réutiliser le KeyPackage d'un membre déjà présent", async () => {
      const { room, db } = await aliceRoom();
      const bobKp = await bob.generateKeyPackage();
      await room.addMembers(bobKp.publicPackage);
      await room.confirm();

      const cause = await expectAddRejected(room, db, bobKp.publicPackage);
      expect(cause).toBeInstanceOf(ValidationError);
    });
  });

  // -------------------------------------------------------------------------

  describe("robustesse", () => {
    it("ne modifie pas les tableaux d'entrée", async () => {
      const { room } = await aliceRoom();
      const keyPackages = [
        (await bob.generateKeyPackage()).publicPackage,
        (await carol.generateKeyPackage()).publicPackage,
      ];
      const before = keyPackages.map(hex);

      await room.addMembers(keyPackages);

      expect(keyPackages.map(hex)).toEqual(before);
    });

    it("sérialise deux ajouts concurrents : le second est refusé (COMMIT_PENDING)", async () => {
      const { room, db } = await aliceRoom();
      const bobKp = await bob.generateKeyPackage();
      const carolKp = await carol.generateKeyPackage();

      const results = await Promise.allSettled([
        room.addMembers(bobKp.publicPackage),
        room.addMembers(carolKp.publicPackage),
      ]);

      expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
      const rejected = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
      expect(((rejected.reason as RunnerError).cause as RoomError).code).toBe("COMMIT_PENDING");

      await room.confirm();
      expect(room.memberCount).toBe(2);
      expect(db.get(room.groupId)!.epoch).toBe(1n);
    });

    it("garde le commit en attente si le store refuse l'écriture au confirm()", async () => {
      let fail = false;
      const { room, db } = await aliceRoom({ failWrites: () => fail });
      await room.addMembers((await bob.generateKeyPackage()).publicPackage);

      fail = true;
      await expect(room.confirm()).rejects.toBeInstanceOf(RunnerError);

      // Le commit a peut-être déjà été distribué : il doit rester possible de le confirmer.
      expect(db.get(room.groupId)!.epoch).toBe(0n);
      expect(room.hasPendingCommit, "le commit en attente ne doit pas être perdu").toBe(true);

      fail = false;
      await room.confirm();
      expect(room.epoch).toBe(1n);
      expect(db.get(room.groupId)!.epoch).toBe(1n);
    });
  });
});
