/**
 * POC-006 — Rotation des secrets (update)
 * Suite : MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
 *
 * `update()` produit un commit « vide » : il ne change pas la composition du groupe,
 * mais renouvelle les clés de l'émetteur et fait passer le groupe à l'epoch suivante.
 */
import {
  clientStateDecoder,
  decode,
  getGroupMembers,
  leafNodeSources,
  mlsMessageDecoder,
  unsafeTestingAuthenticationService,
  wireformats,
  type ClientState,
} from "ts-mls";
import { beforeAll, describe, expect, it } from "vitest";

import { BytesKeyedStore } from "../src/memory.js";
import {
  RoomError,
  type MlsEngineAdapterCommit,
  type MlsEngineAdapterOptions,
  type MlsEngineAdapterSnapshot,
  type RoomKind,
} from "../src/mls-engine-adapter.js";
import { TsMlsImpl } from "../src/ts-mls/ts-mls-engine-impl.js";
import { TsMlsEngineAdapter } from "../src/ts-mls/ts-mls-engine-adapter.js";
import { RunnerError } from "../src/utils/function-runner.js";

// ---------------------------------------------------------------------------
// Utilitaires
// ---------------------------------------------------------------------------

type Store = MlsEngineAdapterOptions["store"];
type Side = { room: TsMlsEngineAdapter; db: BytesKeyedStore<MlsEngineAdapterSnapshot>; impl: TsMlsImpl };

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

function decodeState(snapshot: MlsEngineAdapterSnapshot): ClientState {
  const state = decode(clientStateDecoder, snapshot.state.slice());
  if (!state) throw new Error("état illisible");
  return state;
}

const stateOf = (side: Side) => decodeState(side.db.get(side.room.groupId)!);
const bytesOf = (side: Side) => hex(side.db.get(side.room.groupId)!.state);
const authenticatorOf = (side: Side) => hex(stateOf(side).keySchedule.epochAuthenticator);
const treeHashOf = (side: Side) => hex(stateOf(side).groupContext.treeHash);
const leavesOf = (side: Side) => getGroupMembers(stateOf(side));

/** Résultat d'une promesse : la valeur, ou la cause de l'erreur de la file d'exécution. */
async function outcome<T>(promise: Promise<T>) {
  try {
    return { ok: true as const, value: await promise };
  } catch (error) {
    expect(error).toBeInstanceOf(RunnerError);
    return { ok: false as const, cause: (error as RunnerError).cause };
  }
}

function codeOf(cause: unknown): string {
  expect(cause).toBeInstanceOf(RoomError);
  return (cause as RoomError).code;
}

/** Fait passer l'epoch : `from` met à jour, confirme, et tous les `others` traitent le commit. */
async function rotate(from: Side, others: Side[]): Promise<MlsEngineAdapterCommit> {
  const result = await from.room.update();
  await from.room.confirm();
  for (const other of others) await other.room.receive(result.commit.slice());
  return result;
}

// ---------------------------------------------------------------------------

describe("POC-006 — rotation des secrets", () => {
  const auth = unsafeTestingAuthenticationService;
  let alice: TsMlsImpl;
  let bob: TsMlsImpl;
  let carol: TsMlsImpl;

  beforeAll(async () => {
    alice = await TsMlsImpl.create({ authService: auth, identity: "alice" });
    bob = await TsMlsImpl.create({ authService: auth, identity: "bob" });
    carol = await TsMlsImpl.create({ authService: auth, identity: "carol" });
  });

  /** Alice crée un groupe et y ajoute les autres ; tout le monde est à jour (epoch 1). */
  async function group(others: TsMlsImpl[] = [bob], options: { kind?: RoomKind } = {}) {
    const a = memoryStore();
    const aliceRoom = await TsMlsEngineAdapter.open({ impl: alice, store: a.store });
    await aliceRoom.createGroup({ kind: options.kind });

    const keyPackages = await Promise.all(others.map((o) => o.generateKeyPackage()));
    const { welcome } = await aliceRoom.addMembers(keyPackages.map((k) => k.publicPackage));
    await aliceRoom.confirm();

    const members: Side[] = await Promise.all(
      others.map(async (impl, i) => {
        const m = memoryStore();
        const room = await TsMlsEngineAdapter.open({ impl, store: m.store });
        await room.joinGroup({ welcome: welcome!, keyPackage: keyPackages[i]! });
        return { room, db: m.db, impl };
      }),
    );

    const aliceSide: Side = { room: aliceRoom, db: a.db, impl: alice };
    return { alice: aliceSide, bob: members[0]!, carol: members[1], members };
  }

  /** Copie d'un état persisté dans une nouvelle room : ce que verrait un attaquant qui l'a volé. */
  async function stolenCopy(side: Side): Promise<Side> {
    const stolen = side.db.get(side.room.groupId)!;
    const { db, store } = memoryStore();
    db.set(stolen.groupId, {
      ...stolen,
      groupId: stolen.groupId.slice(),
      state: stolen.state.slice(),
    });
    const room = await TsMlsEngineAdapter.restore(stolen.groupId.slice(), { impl: side.impl, store });
    return { room, db, impl: side.impl };
  }

  // -------------------------------------------------------------------------

  describe("mise à jour par Alice", () => {
    let g: Awaited<ReturnType<typeof group>>;
    let before: {
      epoch: bigint;
      state: string;
      treeHash: string;
      authenticator: string;
      aliceHpke: string;
      aliceSignature: string;
      bobHpke: string;
      bobSignature: string;
    };
    let update: MlsEngineAdapterCommit;

    beforeAll(async () => {
      g = await group();
      const [a, b] = leavesOf(g.alice);
      before = {
        epoch: g.alice.room.epoch,
        state: bytesOf(g.alice),
        treeHash: treeHashOf(g.alice),
        authenticator: authenticatorOf(g.alice),
        aliceHpke: hex(a!.hpkePublicKey),
        aliceSignature: hex(a!.signaturePublicKey),
        bobHpke: hex(b!.hpkePublicKey),
        bobSignature: hex(b!.signaturePublicKey),
      };
      update = await g.alice.room.update();
    });

    it("produit un commit privé, sans Welcome", () => {
      expect(update.commit.length).toBeGreaterThan(0);
      expect(update.welcome).toBeUndefined();
      expect(decode(mlsMessageDecoder, update.commit.slice())!.wireformat).toBe(
        wireformats.mls_private_message,
      );
    });

    it("reste en attente : ni changement d'epoch ni écriture dans le store", () => {
      expect(g.alice.room.hasPendingCommit).toBe(true);
      expect(g.alice.room.epoch).toBe(before.epoch);
      expect(g.alice.room.memberCount).toBe(2);
      expect(bytesOf(g.alice)).toBe(before.state);
    });

    it("bloque les autres opérations tant que le commit est en attente", async () => {
      const results = [
        await outcome(g.alice.room.send({ text: "x" })),
        await outcome(g.alice.room.update()),
        await outcome(g.alice.room.receive(update.commit.slice())),
        await outcome(g.alice.room.removeMember(1)),
      ];

      for (const result of results) {
        expect(result.ok).toBe(false);
        if (!result.ok) expect(codeOf(result.cause)).toBe("COMMIT_PENDING");
      }
    });

    it("passe à l'epoch suivante après confirm(), sans changer les membres", async () => {
      await g.alice.room.confirm();

      expect(g.alice.room.hasPendingCommit).toBe(false);
      expect(g.alice.room.epoch).toBe(before.epoch + 1n);
      expect(g.alice.room.memberCount).toBe(2);

      const stored = g.alice.db.get(g.alice.room.groupId)!;
      expect(stored.epoch).toBe(before.epoch + 1n);
      expect(bytesOf(g.alice)).not.toBe(before.state);
    });

    it("renouvelle la clé HPKE de la feuille d'Alice, pas sa clé de signature ni celle de Bob", () => {
      const [a, b] = leavesOf(g.alice);

      expect(hex(a!.hpkePublicKey)).not.toBe(before.aliceHpke);
      expect(hex(a!.signaturePublicKey)).toBe(before.aliceSignature);
      expect(a!.leafNodeSource).toBe(leafNodeSources.commit);
      expect(hex(b!.hpkePublicKey)).toBe(before.bobHpke);
      expect(hex(b!.signaturePublicKey)).toBe(before.bobSignature);
    });

    it("renouvelle les secrets de groupe : arbre et authentificateur d'epoch changent", () => {
      expect(treeHashOf(g.alice)).not.toBe(before.treeHash);
      expect(authenticatorOf(g.alice)).not.toBe(before.authenticator);
      expect(stateOf(g.alice).groupContext.epoch).toBe(before.epoch + 1n);
    });

    it("transmet à Bob un commit qu'il traite pour arriver au même état", async () => {
      const received = await g.bob.room.receive(update.commit.slice());

      expect(received.kind).toBe("commit");
      expect(received.senderIndex).toBe(0);
      expect(received.rejected).toBe(false);
      expect(g.bob.room.epoch).toBe(before.epoch + 1n);
      expect(g.bob.db.get(g.bob.room.groupId)!.epoch).toBe(before.epoch + 1n);
      expect(authenticatorOf(g.bob)).toBe(authenticatorOf(g.alice));
      expect(treeHashOf(g.bob)).toBe(treeHashOf(g.alice));
    });

    it("permet d'échanger des messages à la nouvelle epoch, dans les deux sens", async () => {
      const toBob = await g.alice.room.send({ text: "après rotation" });
      const header = decode(mlsMessageDecoder, toBob.slice())! as unknown as {
        privateMessage: { epoch: bigint };
      };
      expect(header.privateMessage.epoch).toBe(before.epoch + 1n);
      expect((await g.bob.room.receive(toBob)).content).toEqual({ text: "après rotation" });

      const toAlice = await g.bob.room.send({ text: "bien reçu" });
      expect((await g.alice.room.receive(toAlice)).content).toEqual({ text: "bien reçu" });
    });
  });

  // -------------------------------------------------------------------------

  describe("qui peut renouveler ses clés", () => {
    it("permet à Bob de mettre à jour, Alice traite son commit", async () => {
      const g = await group();

      await rotate(g.bob, [g.alice]);

      expect(g.alice.room.epoch).toBe(2n);
      expect(g.bob.room.epoch).toBe(2n);
      expect(authenticatorOf(g.alice)).toBe(authenticatorOf(g.bob));

      const [alicePublic, bobPublic] = leavesOf(g.alice);
      expect(bobPublic!.leafNodeSource).toBe(leafNodeSources.commit);
      expect(alicePublic!.leafNodeSource).not.toBe(leafNodeSources.commit);
    });

    it("fonctionne dans un groupe d'un seul membre", async () => {
      const { db, store } = memoryStore();
      const room = await TsMlsEngineAdapter.open({ impl: alice, store });
      await room.createGroup();

      await room.update();
      await room.confirm();

      expect(room.epoch).toBe(1n);
      expect(room.memberCount).toBe(1);
      expect(db.get(room.groupId)!.epoch).toBe(1n);
    });

    it("fonctionne dans une conversation directe", async () => {
      const g = await group([bob], { kind: "direct" });

      await rotate(g.alice, [g.bob]);

      expect(g.bob.room.epoch).toBe(2n);
      expect(g.bob.room.kind).toBe("direct");
      expect(g.bob.room.memberCount).toBe(2);
    });

    it("amène Bob et Carol à l'état d'Alice, puis laisse Carol renouveler à son tour", async () => {
      const g = await group([bob, carol]);
      const [b, c] = g.members as [Side, Side];

      await rotate(g.alice, [b, c]);
      expect(new Set([g.alice, b, c].map(authenticatorOf)).size).toBe(1);

      await rotate(c, [g.alice, b]);
      expect(g.alice.room.epoch).toBe(3n);
      expect(new Set([g.alice, b, c].map(authenticatorOf)).size).toBe(1);

      const message = await b.room.send({ text: "tout le monde suit" });
      expect((await g.alice.room.receive(message.slice())).content).toEqual({
        text: "tout le monde suit",
      });
      expect((await c.room.receive(message.slice())).content).toEqual({
        text: "tout le monde suit",
      });
    });

    it("enchaîne six rotations alternées avec des secrets distincts à chaque epoch", async () => {
      const g = await group();
      const authenticators = new Set([authenticatorOf(g.alice)]);

      for (let i = 0; i < 6; i++) {
        const [from, to] = i % 2 === 0 ? [g.alice, g.bob] : [g.bob, g.alice];
        await rotate(from, [to]);
        authenticators.add(authenticatorOf(g.alice));
      }

      expect(g.alice.room.epoch).toBe(7n);
      expect(g.bob.room.epoch).toBe(7n);
      expect(authenticators.size).toBe(7);
      const message = await g.alice.room.send({ text: "epoch 7" });
      expect((await g.bob.room.receive(message)).content).toEqual({ text: "epoch 7" });
    });
  });

  // -------------------------------------------------------------------------

  describe("commit refusé par le serveur", () => {
    it("revient à l'epoch courante avec la clé de feuille d'origine, et Bob n'a rien à faire", async () => {
      const g = await group();
      const aliceLeaf = hex(leavesOf(g.alice)[0]!.hpkePublicKey);

      await g.alice.room.update();
      await g.alice.room.reject();

      expect(g.alice.room.hasPendingCommit).toBe(false);
      expect(g.alice.room.epoch).toBe(1n);
      expect(hex(leavesOf(g.alice)[0]!.hpkePublicKey)).toBe(aliceLeaf);

      const message = await g.alice.room.send({ text: "toujours epoch 1" });
      expect((await g.bob.room.receive(message)).content).toEqual({ text: "toujours epoch 1" });
    });

    it("permet une nouvelle mise à jour après un refus", async () => {
      const g = await group();
      await g.alice.room.update();
      await g.alice.room.reject();

      await rotate(g.alice, [g.bob]);

      expect(g.alice.room.epoch).toBe(2n);
      expect(g.bob.room.epoch).toBe(2n);
      expect(authenticatorOf(g.alice)).toBe(authenticatorOf(g.bob));
    });

    it("résout deux mises à jour simultanées : le perdant refuse la sienne et traite celle du gagnant", async () => {
      const g = await group();
      const fromAlice = await g.alice.room.update();
      const fromBob = await g.bob.room.update();
      expect(fromBob.commit.length).toBeGreaterThan(0);

      // Le serveur retient celle d'Alice.
      await g.alice.room.confirm();
      await g.bob.room.reject();
      await g.bob.room.receive(fromAlice.commit.slice());

      expect(g.alice.room.epoch).toBe(2n);
      expect(g.bob.room.epoch).toBe(2n);
      expect(authenticatorOf(g.alice)).toBe(authenticatorOf(g.bob));

      const message = await g.bob.room.send({ text: "synchronisés" });
      expect((await g.alice.room.receive(message)).content).toEqual({ text: "synchronisés" });
    });

    it("sérialise deux update() concurrents : le second est refusé (COMMIT_PENDING)", async () => {
      const g = await group();

      const results = await Promise.all(
        [g.alice.room.update(), g.alice.room.update()].map(outcome),
      );

      expect(results.filter((r) => r.ok)).toHaveLength(1);
      const failed = results.find((r) => !r.ok)!;
      if (!failed.ok) expect(codeOf(failed.cause)).toBe("COMMIT_PENDING");
    });
  });

  // -------------------------------------------------------------------------

  describe("sécurité après compromission", () => {
    it("exclut un attaquant qui a volé l'état d'Alice, dès qu'Alice renouvelle ses clés", async () => {
      const g = await group();
      const attacker = await stolenCopy(g.alice); // fuite de l'état d'Alice à l'epoch 1

      // Témoin : avant la rotation d'Alice, l'attaquant suit sans effort les commits de Bob
      // (il détient la clé de la feuille d'Alice, vers laquelle ils sont chiffrés).
      const bobCommit = await rotate(g.bob, [g.alice]);
      await attacker.room.receive(bobCommit.commit.slice());
      expect(attacker.room.epoch).toBe(2n);
      const early = await g.bob.room.send({ text: "avant rotation" });
      expect((await attacker.room.receive(early.slice())).content).toEqual({
        text: "avant rotation",
      });
      await g.alice.room.receive(early.slice());

      // Alice renouvelle ses clés : la clé volée ne vaut plus rien pour la suite.
      await rotate(g.alice, [g.bob]);
      const nextBobCommit = await rotate(g.bob, [g.alice]);
      const late = await g.bob.room.send({ text: "après rotation" });

      const stuck = bytesOf(attacker);
      for (const [bytes, staleCommit] of [
        [nextBobCommit.commit, true],
        [late, false],
      ] as const) {
        const result = await outcome(attacker.room.receive(bytes.slice()));
        expect(result.ok).toBe(staleCommit);
        if (staleCommit && result.ok) expect(result.value.rejected).toBe(true);
      }
      expect(bytesOf(attacker)).toBe(stuck);
      expect(attacker.room.epoch).toBe(2n);
      expect(g.alice.room.epoch).toBe(4n);

      expect((await g.alice.room.receive(late.slice())).content).toEqual({
        text: "après rotation",
      });
    });

    it("ne protège pas contre la fuite de l'état de Bob tant que Bob n'a pas renouvelé ses clés", async () => {
      const g = await group();
      const attacker = await stolenCopy(g.bob); // fuite de l'état de Bob à l'epoch 1

      // La rotation d'Alice est lisible par l'attaquant : il détient la clé de la feuille de Bob.
      const aliceCommit = await rotate(g.alice, [g.bob]);
      await attacker.room.receive(aliceCommit.commit.slice());
      const message = await g.alice.room.send({ text: "après la rotation d'Alice" });
      expect((await attacker.room.receive(message.slice())).content).toEqual({
        text: "après la rotation d'Alice",
      });
      await g.bob.room.receive(message.slice());

      // Dès que Bob renouvelle les siennes, l'attaquant est exclu.
      const bobCommit = await rotate(g.bob, [g.alice]);
      const secret = await g.alice.room.send({ text: "après la rotation de Bob" });

      const stuck = bytesOf(attacker);
      for (const bytes of [bobCommit.commit, secret]) {
        expect((await outcome(attacker.room.receive(bytes.slice()))).ok).toBe(false);
      }
      expect(bytesOf(attacker)).toBe(stuck);
      expect((await g.bob.room.receive(secret.slice())).content).toEqual({
        text: "après la rotation de Bob",
      });
    });
  });

  // -------------------------------------------------------------------------

  describe("fenêtre de rétention des anciennes epochs", () => {
    /** Alice envoie à l'epoch 1, puis le groupe fait `rotations` rotations avant que Bob lise. */
    async function lateReader(rotations: number) {
      const g = await group();
      const old = await g.alice.room.send({ text: "message de l'epoch 1" });
      for (let i = 0; i < rotations; i++) await rotate(g.alice, [g.bob]);
      return { g, old };
    }

    it("lit encore un message de l'epoch précédente (livraison tardive)", async () => {
      const { g, old } = await lateReader(1);

      expect(g.bob.room.epoch).toBe(2n);
      expect((await g.bob.room.receive(old)).content).toEqual({ text: "message de l'epoch 1" });
    });

    it("lit encore un message vieux de quatre epochs", async () => {
      const { g, old } = await lateReader(4);

      expect((await g.bob.room.receive(old)).content).toEqual({ text: "message de l'epoch 1" });
    });

    it("ne peut plus lire un message vieux de cinq epochs, et l'état ne change pas", async () => {
      const { g, old } = await lateReader(5);
      const before = bytesOf(g.bob);

      expect((await outcome(g.bob.room.receive(old))).ok).toBe(false);
      expect(bytesOf(g.bob)).toBe(before);
    });
  });

  // -------------------------------------------------------------------------

  describe("commits refusés (l'état ne doit pas changer)", () => {
    it("refuse le rejeu d'un commit déjà traité", async () => {
      const g = await group();
      const { commit } = await rotate(g.alice, [g.bob]);
      const before = bytesOf(g.bob);

      const result = await outcome(g.bob.room.receive(commit.slice()));
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.rejected).toBe(true);
      expect(g.bob.room.epoch).toBe(2n);
      expect(bytesOf(g.bob)).toBe(before);
    });

    it("refuse que l'émetteur retraite son propre commit", async () => {
      const g = await group();
      const { commit } = await rotate(g.alice, [g.bob]);
      const before = bytesOf(g.alice);

      const result = await outcome(g.alice.room.receive(commit.slice()));
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.rejected).toBe(true);
      expect(bytesOf(g.alice)).toBe(before);
    });

    it("refuse un commit altéré, puis traite l'original", async () => {
      const g = await group();
      const update = await g.alice.room.update();
      await g.alice.room.confirm();
      const tampered = update.commit.slice();
      tampered[Math.floor(tampered.length / 2)]! ^= 1;
      const before = bytesOf(g.bob);

      expect((await outcome(g.bob.room.receive(tampered))).ok).toBe(false);
      expect(bytesOf(g.bob)).toBe(before);

      await g.bob.room.receive(update.commit.slice());
      expect(g.bob.room.epoch).toBe(2n);
    });

    it("refuse un commit reçu en avance, puis accepte les deux dans l'ordre", async () => {
      const g = await group();
      const first = await g.alice.room.update();
      await g.alice.room.confirm();
      const second = await g.alice.room.update();
      await g.alice.room.confirm();
      const before = bytesOf(g.bob);

      const result = await outcome(g.bob.room.receive(second.commit.slice()));
      expect(result.ok).toBe(true);
      if (result.ok) expect(result.value.rejected).toBe(true);
      expect(g.bob.room.epoch).toBe(1n);
      expect(bytesOf(g.bob)).toBe(before);

      await g.bob.room.receive(first.commit.slice());
      await g.bob.room.receive(second.commit.slice());
      expect(g.bob.room.epoch).toBe(3n);
      expect(authenticatorOf(g.bob)).toBe(authenticatorOf(g.alice));
    });

    it("rattrape plusieurs epochs avec des commits reçus dans le désordre", async () => {
      const g = await group();
      const first = await g.alice.room.update();
      await g.alice.room.confirm();
      const second = await g.alice.room.update();
      await g.alice.room.confirm();
      const third = await g.alice.room.update();
      await g.alice.room.confirm();

      const received = await g.bob.room.catchUp([third.commit, first.commit, second.commit]);

      expect(received).toHaveLength(3);
      expect(received.every((message) => message.kind === "commit" && !message.rejected)).toBe(
        true,
      );
      expect(g.bob.room.epoch).toBe(4n);
      expect(authenticatorOf(g.bob)).toBe(authenticatorOf(g.alice));
    });

    it("garde l'état si l'écriture échoue à la réception, puis retraite le même commit", async () => {
      let fail = false;
      const a = memoryStore();
      const aliceRoom = await TsMlsEngineAdapter.open({ impl: alice, store: a.store });
      await aliceRoom.createGroup();
      const bobKp = await bob.generateKeyPackage();
      const { welcome } = await aliceRoom.addMembers(bobKp.publicPackage);
      await aliceRoom.confirm();
      const m = memoryStore({ failWrites: () => fail });
      const bobRoom = await TsMlsEngineAdapter.open({ impl: bob, store: m.store });
      await bobRoom.joinGroup({ welcome: welcome!, keyPackage: bobKp });
      const bobSide: Side = { room: bobRoom, db: m.db, impl: bob };

      const { commit } = await aliceRoom.update();
      await aliceRoom.confirm();
      const before = bytesOf(bobSide);

      fail = true;
      expect((await outcome(bobRoom.receive(commit.slice()))).ok).toBe(false);
      expect(bytesOf(bobSide)).toBe(before);
      expect(bobRoom.epoch).toBe(1n);

      fail = false;
      await bobRoom.receive(commit.slice());
      expect(bobRoom.epoch).toBe(2n);
    });

    it("ne modifie pas les octets du commit reçu", async () => {
      const g = await group();
      const { commit } = await g.alice.room.update();
      await g.alice.room.confirm();
      const snapshot = hex(commit);

      await g.bob.room.receive(commit);

      expect(hex(commit)).toBe(snapshot);
    });
  });
});
