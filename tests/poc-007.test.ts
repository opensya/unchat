/**
 * POC-007 — Suppression d'un membre avec UpdatePath
 * Suite : MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
 *
 * Retirer un membre n'a de sens que si celui qui retire renouvelle ses clés dans le même commit
 * (UpdatePath) : sans cela, le membre retiré pourrait encore dériver les secrets de l'epoch suivante.
 */
import {
  clientStateDecoder,
  createCommit,
  decode,
  defaultProposalTypes,
  encode,
  getGroupMembers,
  leafNodeSources,
  mlsMessageDecoder,
  mlsMessageEncoder,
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
type Side = {
  room: TsMlsEngineAdapter;
  db: BytesKeyedStore<MlsEngineAdapterSnapshot>;
  impl: TsMlsImpl;
};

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

/** « 0:alice 2:carol » : indice de feuille et identité de chaque membre. */
async function rosterOf(side: Side): Promise<string> {
  const members = await side.room.members();
  return members.map((m) => `${m.index}:${new TextDecoder().decode(m.identity)}`).join(" ");
}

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

describe("POC-007 — suppression d'un membre avec UpdatePath", () => {
  const auth = unsafeTestingAuthenticationService;
  let alice: TsMlsImpl;
  let bob: TsMlsImpl;
  let carol: TsMlsImpl;
  let dave: TsMlsImpl;

  beforeAll(async () => {
    alice = await TsMlsImpl.create({ authService: auth, identity: "alice" });
    bob = await TsMlsImpl.create({ authService: auth, identity: "bob" });
    carol = await TsMlsImpl.create({ authService: auth, identity: "carol" });
    dave = await TsMlsImpl.create({ authService: auth, identity: "dave" });
  });

  /** Alice crée un groupe et y ajoute Bob (indice 1) puis Carol (indice 2) : tous à l'epoch 1. */
  async function group(options: { kind?: RoomKind; failBobWrites?: () => boolean } = {}) {
    const others = options.kind === "direct" ? [bob] : [bob, carol];
    const a = memoryStore();
    const aliceRoom = await TsMlsEngineAdapter.open({ impl: alice, store: a.store });
    await aliceRoom.createGroup({ kind: options.kind });

    const keyPackages = await Promise.all(others.map((o) => o.generateKeyPackage()));
    const { welcome } = await aliceRoom.addMembers(keyPackages.map((k) => k.publicPackage));
    await aliceRoom.confirm();

    const members: Side[] = await Promise.all(
      others.map(async (impl, i) => {
        const m = memoryStore({ failWrites: impl === bob ? options.failBobWrites : undefined });
        const room = await TsMlsEngineAdapter.open({ impl, store: m.store });
        await room.joinGroup({ welcome: welcome!, keyPackage: keyPackages[i]! });
        return { room, db: m.db, impl };
      }),
    );

    const aliceSide: Side = { room: aliceRoom, db: a.db, impl: alice };
    return { alice: aliceSide, bob: members[0]!, carol: members[1]! };
  }

  /** Copie d'un état persisté dans une nouvelle room : l'appareil d'un membre qui n'a rien traité. */
  async function deviceCopy(side: Side): Promise<Side> {
    const saved = side.db.get(side.room.groupId)!;
    const { db, store } = memoryStore();
    db.set(saved.groupId, {
      ...saved,
      groupId: saved.groupId.slice(),
      state: saved.state.slice(),
    });
    const room = await TsMlsEngineAdapter.restore(saved.groupId.slice(), {
      impl: side.impl,
      store,
    });
    return { room, db, impl: side.impl };
  }

  /** Un retrait refusé ne doit rien changer : ni commit en attente, ni epoch, ni état. */
  async function expectRemovalRefused(side: Side, memberIndex: number, code: string) {
    const before = { epoch: side.room.epoch, state: bytesOf(side) };

    const result = await outcome(side.room.removeMember(memberIndex));

    expect(result.ok, "le retrait aurait dû être refusé").toBe(false);
    if (!result.ok) expect(codeOf(result.cause)).toBe(code);
    expect(side.room.hasPendingCommit).toBe(false);
    expect(side.room.epoch).toBe(before.epoch);
    expect(bytesOf(side)).toBe(before.state);
  }

  // -------------------------------------------------------------------------

  describe("Alice retire Bob d'un groupe de trois", () => {
    let g: Awaited<ReturnType<typeof group>>;
    let removal: MlsEngineAdapterCommit;
    let before: {
      epoch: bigint;
      state: string;
      treeHash: string;
      authenticator: string;
      aliceHpke: string;
      aliceSignature: string;
      carolHpke: string;
      carolSignature: string;
    };

    beforeAll(async () => {
      g = await group();
      const [a, , c] = leavesOf(g.alice);
      before = {
        epoch: g.alice.room.epoch,
        state: bytesOf(g.alice),
        treeHash: treeHashOf(g.alice),
        authenticator: authenticatorOf(g.alice),
        aliceHpke: hex(a!.hpkePublicKey),
        aliceSignature: hex(a!.signaturePublicKey),
        carolHpke: hex(c!.hpkePublicKey),
        carolSignature: hex(c!.signaturePublicKey),
      };
      removal = await g.alice.room.removeMember(1);
    });

    it("produit un commit privé, sans Welcome", () => {
      expect(removal.commit.length).toBeGreaterThan(0);
      expect(removal.welcome).toBeUndefined();
      expect(decode(mlsMessageDecoder, removal.commit.slice())!.wireformat).toBe(
        wireformats.mls_private_message,
      );
    });

    it("reste en attente : ni changement d'epoch ni écriture, et la liste des membres reste lisible", async () => {
      expect(g.alice.room.hasPendingCommit).toBe(true);
      expect(g.alice.room.epoch).toBe(before.epoch);
      expect(g.alice.room.memberCount).toBe(3);
      expect(bytesOf(g.alice)).toBe(before.state);
      expect(await rosterOf(g.alice)).toBe("0:alice 1:bob 2:carol");
    });

    it("bloque les autres opérations tant que le commit est en attente", async () => {
      const results = [
        await outcome(g.alice.room.send({ text: "x" })),
        await outcome(g.alice.room.update()),
        await outcome(g.alice.room.removeMember(2)),
        await outcome(g.alice.room.receive(removal.commit.slice())),
        await outcome(g.alice.room.addMembers((await dave.generateKeyPackage()).publicPackage)),
      ];

      for (const result of results) {
        expect(result.ok).toBe(false);
        if (!result.ok) expect(codeOf(result.cause)).toBe("COMMIT_PENDING");
      }
    });

    it("passe à l'epoch suivante avec deux membres après confirm()", async () => {
      await g.alice.room.confirm();

      expect(g.alice.room.hasPendingCommit).toBe(false);
      expect(g.alice.room.epoch).toBe(before.epoch + 1n);
      expect(g.alice.room.memberCount).toBe(2);
      expect(g.alice.db.get(g.alice.room.groupId)!.epoch).toBe(before.epoch + 1n);
      expect(g.alice.db.get(g.alice.room.groupId)!.memberCount).toBe(2);
      expect(await rosterOf(g.alice)).toBe("0:alice 2:carol");
    });

    it("retire Bob de l'arbre et renouvelle les clés d'Alice (UpdatePath)", () => {
      const state = stateOf(g.alice);
      const [a, c] = leavesOf(g.alice);

      // La feuille de Bob (indice 1, nœud 2) est vidée.
      expect(state.ratchetTree[2]).toBeUndefined();

      // Preuve de l'UpdatePath : la clé de la feuille d'Alice est neuve, sa source est « commit ».
      expect(hex(a!.hpkePublicKey)).not.toBe(before.aliceHpke);
      expect(a!.leafNodeSource).toBe(leafNodeSources.commit);
      expect(hex(a!.signaturePublicKey)).toBe(before.aliceSignature);

      // Carol n'est pas touchée.
      expect(hex(c!.hpkePublicKey)).toBe(before.carolHpke);
      expect(hex(c!.signaturePublicKey)).toBe(before.carolSignature);
    });

    it("renouvelle les secrets de groupe", () => {
      expect(treeHashOf(g.alice)).not.toBe(before.treeHash);
      expect(authenticatorOf(g.alice)).not.toBe(before.authenticator);
    });

    it("fait traiter le retrait à Carol, qui arrive au même état qu'Alice", async () => {
      const received = await g.carol.room.receive(removal.commit.slice());

      expect(received.kind).toBe("commit");
      expect(received.senderIndex).toBe(0);
      expect(received.rejected).toBe(false);
      expect(received.removed).toBe(false);
      expect(g.carol.room.isRemoved).toBe(false);
      expect(g.carol.room.epoch).toBe(before.epoch + 1n);
      expect(g.carol.room.memberCount).toBe(2);
      expect(authenticatorOf(g.carol)).toBe(authenticatorOf(g.alice));
      expect(treeHashOf(g.carol)).toBe(treeHashOf(g.alice));
      expect(await rosterOf(g.carol)).toBe("0:alice 2:carol");
    });

    it("permet à Alice et Carol d'échanger à la nouvelle epoch", async () => {
      const toCarol = await g.alice.room.send({ text: "sans Bob" });
      const header = decode(mlsMessageDecoder, toCarol.slice())! as unknown as {
        privateMessage: { epoch: bigint };
      };
      expect(header.privateMessage.epoch).toBe(before.epoch + 1n);
      expect((await g.carol.room.receive(toCarol)).content).toEqual({ text: "sans Bob" });

      const toAlice = await g.carol.room.send({ text: "reçu" });
      expect((await g.alice.room.receive(toAlice)).content).toEqual({ text: "reçu" });
    });

    it("apprend à Bob qu'il est retiré, et ne lui laisse aucun secret", async () => {
      const received = await g.bob.room.receive(removal.commit.slice());

      expect(received.kind).toBe("commit");
      expect(received.removed).toBe(true);
      expect(received.rejected).toBe(false);
      expect(g.bob.room.isRemoved).toBe(true);
      expect(g.bob.room.epoch).toBe(before.epoch); // dernière epoch dont il a fait partie

      const saved = g.bob.db.get(g.bob.room.groupId)!;
      expect(saved.removed).toBe(true);
      expect(saved.state.length).toBe(0);
      expect(hex(saved.groupId)).toBe(hex(g.alice.room.groupId));
    });

    it("refuse toute opération à Bob (REMOVED)", async () => {
      const operations: Promise<unknown>[] = [
        g.bob.room.send({ text: "x" }),
        g.bob.room.update(),
        g.bob.room.removeMember(0),
        g.bob.room.addMembers((await dave.generateKeyPackage()).publicPackage),
        g.bob.room.receive(new Uint8Array([1])),
        g.bob.room.catchUp([]),
        g.bob.room.members(),
      ];

      for (const operation of operations) {
        const result = await outcome(operation);
        expect(result.ok).toBe(false);
        if (!result.ok) expect(codeOf(result.cause)).toBe("REMOVED");
      }
    });

    it("garde Bob retiré après un redémarrage", async () => {
      const restored = await TsMlsEngineAdapter.restore(g.bob.room.groupId, {
        impl: bob,
        store: {
          snapshot: {
            read: (groupId) => g.bob.db.get(groupId),
            write: (snapshot) => {
              g.bob.db.set(snapshot.groupId, snapshot);
            },
          },
        },
      });

      expect(restored.isRemoved).toBe(true);
      const result = await outcome(restored.send({ text: "x" }));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(codeOf(result.cause)).toBe("REMOVED");
    });
  });

  // -------------------------------------------------------------------------

  describe("indices des membres", () => {
    it("liste les membres avec leur indice de feuille", async () => {
      const g = await group();

      expect(await rosterOf(g.alice)).toBe("0:alice 1:bob 2:carol");
      expect(await rosterOf(g.bob)).toBe("0:alice 1:bob 2:carol");
    });

    it("laisse l'indice de Carol inchangé quand Bob est retiré", async () => {
      const g = await group();

      await g.alice.room.removeMember(1);
      await g.alice.room.confirm();

      expect(await rosterOf(g.alice)).toBe("0:alice 2:carol");
    });

    it("réattribue l'indice libéré au membre suivant", async () => {
      const g = await group();
      const removal = await g.alice.room.removeMember(1);
      await g.alice.room.confirm();
      await g.carol.room.receive(removal.commit.slice());

      const added = await g.alice.room.addMembers((await dave.generateKeyPackage()).publicPackage);
      await g.alice.room.confirm();
      await g.carol.room.receive(added.commit.slice());

      expect(await rosterOf(g.alice)).toBe("0:alice 1:dave 2:carol");
      expect(await rosterOf(g.carol)).toBe("0:alice 1:dave 2:carol");
      expect(g.alice.room.memberCount).toBe(3);
      expect(g.alice.room.epoch).toBe(3n);
    });
  });

  // -------------------------------------------------------------------------

  describe("retraits refusés avant tout commit", () => {
    it("refuse qu'un membre se retire lui-même", async () => {
      const g = await group();

      await expectRemovalRefused(g.alice, 0, "INVALID_INPUT");
      await expectRemovalRefused(g.bob, 1, "INVALID_INPUT");
    });

    it("refuse un indice hors de l'arbre", async () => {
      const g = await group();

      await expectRemovalRefused(g.alice, 9, "INVALID_INPUT");
    });

    it("refuse un indice invalide (négatif ou non entier)", async () => {
      const g = await group();

      await expectRemovalRefused(g.alice, -1, "INVALID_INPUT");
      await expectRemovalRefused(g.alice, 1.5, "INVALID_INPUT");
    });

    it("refuse de retirer un membre déjà retiré", async () => {
      const g = await group();
      await g.alice.room.removeMember(1);
      await g.alice.room.confirm();

      await expectRemovalRefused(g.alice, 1, "INVALID_INPUT");
    });
  });

  // -------------------------------------------------------------------------

  describe("conversation directe", () => {
    it("refuse de retirer l'autre membre", async () => {
      const g = await group({ kind: "direct" });

      await expectRemovalRefused(g.alice, 1, "POLICY_VIOLATION");
      expect(g.alice.room.memberCount).toBe(2);
    });

    it("ignore un retrait forgé par l'autre membre, et Bob continue à lire Alice", async () => {
      const g = await group({ kind: "direct" });
      // Alice contourne l'adaptateur et forge, avec ts-mls, un retrait valide pour MLS.
      const forged = await createCommit({
        context: alice.context(),
        state: stateOf(g.alice),
        extraProposals: [{ proposalType: defaultProposalTypes.remove, remove: { removed: 1 } }],
      });
      const before = g.bob.room.epoch;

      const received = await g.bob.room.receive(encode(mlsMessageEncoder, forged.commit));

      expect(received.rejected).toBe(true);
      expect(received.reason).toBe("policy");
      expect(received.removed).toBe(false);
      expect(g.bob.room.isRemoved).toBe(false);
      expect(g.bob.room.epoch).toBe(before);

      const message = await g.alice.room.send({ text: "toujours là" });
      expect((await g.bob.room.receive(message)).content).toEqual({ text: "toujours là" });
    });
  });

  // -------------------------------------------------------------------------

  describe("qui retire, et conflits avec d'autres commits", () => {
    it("permet à Bob de retirer Carol", async () => {
      const g = await group();

      const removal = await g.bob.room.removeMember(2);
      await g.bob.room.confirm();
      await g.alice.room.receive(removal.commit.slice());
      const carolSide = await g.carol.room.receive(removal.commit.slice());

      expect(carolSide.removed).toBe(true);
      expect(await rosterOf(g.alice)).toBe("0:alice 1:bob");
      expect(authenticatorOf(g.alice)).toBe(authenticatorOf(g.bob));
      expect(leavesOf(g.bob)[1]!.leafNodeSource).toBe(leafNodeSources.commit);
    });

    it("enchaîne deux retraits : Alice reste seule, avec des secrets distincts à chaque epoch", async () => {
      const g = await group();
      const authenticators = new Set([authenticatorOf(g.alice)]);

      for (const index of [1, 2]) {
        await g.alice.room.removeMember(index);
        await g.alice.room.confirm();
        authenticators.add(authenticatorOf(g.alice));
      }

      expect(g.alice.room.epoch).toBe(3n);
      expect(g.alice.room.memberCount).toBe(1);
      expect(await rosterOf(g.alice)).toBe("0:alice");
      expect(authenticators.size).toBe(3);
    });

    it("revient en arrière si le serveur refuse le retrait, et Bob n'a rien à faire", async () => {
      const g = await group();
      const aliceLeaf = hex(leavesOf(g.alice)[0]!.hpkePublicKey);

      await g.alice.room.removeMember(1);
      await g.alice.room.reject();

      expect(g.alice.room.epoch).toBe(1n);
      expect(g.alice.room.memberCount).toBe(3);
      expect(await rosterOf(g.alice)).toBe("0:alice 1:bob 2:carol");
      expect(hex(leavesOf(g.alice)[0]!.hpkePublicKey)).toBe(aliceLeaf);

      const message = await g.alice.room.send({ text: "Bob est toujours là" });
      expect((await g.bob.room.receive(message)).content).toEqual({ text: "Bob est toujours là" });
    });

    it("permet de retirer de nouveau après un refus", async () => {
      const g = await group();
      await g.alice.room.removeMember(1);
      await g.alice.room.reject();

      const removal = await g.alice.room.removeMember(1);
      await g.alice.room.confirm();

      expect(g.alice.room.epoch).toBe(2n);
      expect((await g.bob.room.receive(removal.commit.slice())).removed).toBe(true);
    });

    it("oblige Bob à annuler sa propre mise à jour avant de traiter son retrait", async () => {
      const g = await group();
      await g.bob.room.update(); // en attente chez Bob
      const removal = await g.alice.room.removeMember(1); // le serveur retient celui-ci
      await g.alice.room.confirm();

      const blocked = await outcome(g.bob.room.receive(removal.commit.slice()));
      expect(blocked.ok).toBe(false);
      if (!blocked.ok) expect(codeOf(blocked.cause)).toBe("COMMIT_PENDING");
      expect(g.bob.room.isRemoved).toBe(false);

      await g.bob.room.reject();
      expect((await g.bob.room.receive(removal.commit.slice())).removed).toBe(true);
      expect(g.bob.room.isRemoved).toBe(true);
    });

    it("résout un retrait simultané à la mise à jour de Carol : Carol annule la sienne et suit", async () => {
      const g = await group();
      await g.carol.room.update(); // en attente chez Carol
      const removal = await g.alice.room.removeMember(1);
      await g.alice.room.confirm();

      await g.carol.room.reject();
      await g.carol.room.receive(removal.commit.slice());

      expect(g.carol.room.epoch).toBe(2n);
      expect(authenticatorOf(g.carol)).toBe(authenticatorOf(g.alice));
      expect(await rosterOf(g.carol)).toBe("0:alice 2:carol");
    });
  });

  // -------------------------------------------------------------------------

  describe("sécurité après le retrait", () => {
    /** Alice retire Bob. `bobDevice` est l'appareil de Bob resté à l'epoch 1, avec tous ses secrets. */
    async function afterRemoval() {
      const g = await group();
      const bobDevice = await deviceCopy(g.bob);
      const removal = await g.alice.room.removeMember(1);
      await g.alice.room.confirm();
      await g.carol.room.receive(removal.commit.slice());
      return { g, bobDevice, removal };
    }

    it("n'accorde aucune lecture des nouveaux messages à l'appareil de Bob", async () => {
      const { g, bobDevice } = await afterRemoval();
      const secret = await g.alice.room.send({ text: "après le retrait de Bob" });
      const before = bytesOf(bobDevice);

      const result = await outcome(bobDevice.room.receive(secret.slice()));

      expect(result.ok).toBe(false);
      expect(bytesOf(bobDevice)).toBe(before);
    });

    it("ne laisse aucun secret à l'appareil de Bob qui traite le commit de retrait", async () => {
      const { bobDevice, removal, g } = await afterRemoval();

      const received = await bobDevice.room.receive(removal.commit.slice());

      expect(received.removed).toBe(true);
      expect(bobDevice.db.get(bobDevice.room.groupId)!.state.length).toBe(0);
      const later = await g.alice.room.send({ text: "plus pour Bob" });
      const result = await outcome(bobDevice.room.receive(later));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(codeOf(result.cause)).toBe("REMOVED");
    });

    it("refuse le message qu'un membre retiré écrit APRÈS son retrait avec les clés de l'epoch précédente", async () => {
      const { g, bobDevice } = await afterRemoval();
      const forged = await bobDevice.room.send({ text: "message d'un membre retiré" });
      const before = { alice: g.alice.room.epoch, state: bytesOf(g.alice) };

      for (const side of [g.alice, g.carol]) {
        const received = await side.room.receive(forged.slice());

        expect(received.rejected).toBe(true);
        expect(received.reason).toBe("sender-removed");
        expect(received.content).toEqual({});
        expect(received.senderIndex).toBeUndefined();
      }

      expect(g.alice.room.epoch).toBe(before.alice);
      expect(bytesOf(g.alice)).not.toBe(before.state); // la clé du message est consommée : pas de rejeu
      const next = await g.alice.room.send({ text: "la conversation continue" });
      expect((await g.carol.room.receive(next)).content).toEqual({
        text: "la conversation continue",
      });
    });

    it("n'attribue pas le message de l'ancien Bob au nouveau membre qui a repris son indice", async () => {
      const { g, bobDevice } = await afterRemoval();
      const added = await g.alice.room.addMembers((await dave.generateKeyPackage()).publicPackage);
      await g.alice.room.confirm();
      await g.carol.room.receive(added.commit.slice());
      expect(await rosterOf(g.carol)).toBe("0:alice 1:dave 2:carol");

      const forged = await bobDevice.room.send({ text: "je suis Dave" });
      const received = await g.carol.room.receive(forged);

      expect(received.rejected).toBe(true);
      expect(received.reason).toBe("sender-removed");
      expect(received.senderIndex).toBeUndefined();
    });

    it("lit encore un message tardif d'un membre resté, mais pas celui du membre retiré (compromis assumé)", async () => {
      const g = await group();
      const fromCarol = await g.carol.room.send({ text: "envoyé avant le retrait" });
      const fromBob = await g.bob.room.send({ text: "envoyé avant le retrait" });
      await g.alice.room.removeMember(1);
      await g.alice.room.confirm();

      const carol = await g.alice.room.receive(fromCarol);
      expect(carol.rejected).toBe(false);
      expect(carol.content).toEqual({ text: "envoyé avant le retrait" });
      expect(carol.senderIndex).toBe(2);

      // Un message authentique de Bob ne se distingue pas d'un faux écrit après son retrait.
      const bobMessage = await g.alice.room.receive(fromBob);
      expect(bobMessage.rejected).toBe(true);
      expect(bobMessage.reason).toBe("sender-removed");
    });

    it("ignore le commit qu'un membre retiré produit à l'epoch précédente", async () => {
      const { g, bobDevice } = await afterRemoval();
      const forged = await bobDevice.room.update();
      const before = bytesOf(g.alice);

      const received = await g.alice.room.receive(forged.commit);

      expect(received.rejected).toBe(true);
      expect(received.reason).toBe("stale");
      expect(g.alice.room.epoch).toBe(2n);
      expect(bytesOf(g.alice)).toBe(before);
      expect(await rosterOf(g.alice)).toBe("0:alice 2:carol");
    });
  });

  // -------------------------------------------------------------------------

  describe("rattrapage et persistance", () => {
    it("fait rattraper à Carol le retrait et le commit suivant, dans le désordre", async () => {
      const g = await group();
      const removal = await g.alice.room.removeMember(1);
      await g.alice.room.confirm();
      const next = await g.alice.room.update();
      await g.alice.room.confirm();

      const results = await g.carol.room.catchUp([next.commit, removal.commit]);

      expect(results.map((r) => r.rejected)).toEqual([false, false]);
      expect(g.carol.room.epoch).toBe(3n);
      expect(await rosterOf(g.carol)).toBe("0:alice 2:carol");
      expect(authenticatorOf(g.carol)).toBe(authenticatorOf(g.alice));
    });

    it("s'arrête chez Bob au commit qui le retire, et le lui dit", async () => {
      const g = await group();
      const removal = await g.alice.room.removeMember(1);
      await g.alice.room.confirm();
      const next = await g.alice.room.update();
      await g.alice.room.confirm();

      const results = await g.bob.room.catchUp([removal.commit, next.commit]);

      expect(results).toHaveLength(1);
      expect(results[0]!.removed).toBe(true);
      expect(g.bob.room.isRemoved).toBe(true);
    });

    it("signale qu'il manque un commit plutôt que de laisser croire que tout est à jour", async () => {
      const g = await group();
      await g.alice.room.update();
      await g.alice.room.confirm(); // commit 1, que Carol n'a pas
      const removal = await g.alice.room.removeMember(1);
      await g.alice.room.confirm();

      const received = await g.carol.room.receive(removal.commit.slice());

      expect(received.rejected).toBe(true);
      expect(received.reason).toBe("future");
      expect(g.carol.room.epoch).toBe(1n);
      expect(await rosterOf(g.carol)).toBe("0:alice 1:bob 2:carol");
    });

    it("ne retraite pas deux fois le même retrait", async () => {
      const g = await group();
      const removal = await g.alice.room.removeMember(1);
      await g.alice.room.confirm();
      await g.carol.room.receive(removal.commit.slice());
      const before = bytesOf(g.carol);

      const again = await g.carol.room.receive(removal.commit.slice());

      expect(again.rejected).toBe(true);
      expect(again.reason).toBe("stale");
      expect(bytesOf(g.carol)).toBe(before);
    });

    it("n'efface pas Bob tant que le store refuse l'écriture, puis le retire au nouvel essai", async () => {
      let fail = false;
      const g = await group({ failBobWrites: () => fail });
      const removal = await g.alice.room.removeMember(1);
      await g.alice.room.confirm();
      const before = bytesOf(g.bob);

      fail = true;
      expect((await outcome(g.bob.room.receive(removal.commit.slice()))).ok).toBe(false);
      expect(g.bob.room.isRemoved).toBe(false);
      expect(g.bob.db.get(g.bob.room.groupId)!.removed).toBeUndefined();
      expect(bytesOf(g.bob)).toBe(before);

      fail = false;
      expect((await g.bob.room.receive(removal.commit.slice())).removed).toBe(true);
      expect(g.bob.db.get(g.bob.room.groupId)!.state.length).toBe(0);
    });
  });
});
