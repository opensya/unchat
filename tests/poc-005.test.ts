/**
 * POC-005 — Chiffrement et déchiffrement d'un message
 * Suite : MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519
 */
import {
  clientStateDecoder,
  createApplicationMessage,
  decode,
  encode,
  mlsMessageDecoder,
  mlsMessageEncoder,
  unsafeTestingAuthenticationService,
  wireformats,
} from "ts-mls";
import { beforeAll, describe, expect, it } from "vitest";

import { BytesKeyedStore } from "../src/memory.js";
import { RoomError, type MlsEngineAdapterOptions, type MlsEngineAdapterSnapshot } from "../src/mls-engine-adapter.js";
import { TsMlsImpl } from "../src/ts-mls/ts-mls-engine-impl.js";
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
const text = (s: string) => new TextEncoder().encode(s);
const contains = (haystack: Uint8Array, needle: Uint8Array) =>
  Buffer.from(haystack).includes(Buffer.from(needle));

/** Résultat d'une promesse : la valeur, ou la cause de l'erreur de la file d'exécution. */
async function outcome<T>(promise: Promise<T>) {
  try {
    return { ok: true as const, value: await promise };
  } catch (error) {
    expect(error).toBeInstanceOf(RunnerError);
    return { ok: false as const, cause: (error as RunnerError).cause };
  }
}

function roomErrorCode(cause: unknown): string {
  expect(cause).toBeInstanceOf(RoomError);
  return (cause as RoomError).code;
}

// ---------------------------------------------------------------------------

describe("POC-005 — chiffrement et déchiffrement d'un message", () => {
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
  async function group(
    others: TsMlsImpl[] = [bob],
    options: { aliceFailWrites?: () => boolean; othersFailWrites?: () => boolean } = {},
  ) {
    const a = memoryStore({ failWrites: options.aliceFailWrites });
    const aliceRoom = await TsMlsEngineAdapter.open({ impl: alice, store: a.store });
    await aliceRoom.createGroup();

    const keyPackages = await Promise.all(others.map((o) => o.generateKeyPackage()));
    const { welcome } = await aliceRoom.addMembers(keyPackages.map((k) => k.publicPackage));
    await aliceRoom.confirm();

    const members = await Promise.all(
      others.map(async (impl, i) => {
        const m = memoryStore({ failWrites: options.othersFailWrites });
        const room = await TsMlsEngineAdapter.open({ impl, store: m.store });
        await room.joinGroup({ welcome: welcome!, keyPackage: keyPackages[i]! });
        return { room, db: m.db };
      }),
    );

    const [first] = members;
    return {
      alice: { room: aliceRoom, db: a.db },
      bob: first!,
      members,
    };
  }

  const stateOf = (side: { room: TsMlsEngineAdapter; db: BytesKeyedStore<MlsEngineAdapterSnapshot> }) =>
    hex(side.db.get(side.room.groupId)!.state);

  // -------------------------------------------------------------------------

  describe("aller-retour entre Alice et Bob", () => {
    let g: Awaited<ReturnType<typeof group>>;

    beforeAll(async () => {
      g = await group();
    });

    it("déchiffre le message d'Alice côté Bob", async () => {
      const message = await g.alice.room.send({ text: "bonjour Bob" });
      const received = await g.bob.room.receive(message);

      expect(received.kind).toBe("application");
      expect(received.content).toEqual({ text: "bonjour Bob" });
      expect(received.senderIndex).toBe(0);
      expect(received.rejected).toBe(false);
      expect(received.authenticatedData?.length ?? 0).toBe(0);
    });

    it("déchiffre la réponse de Bob côté Alice", async () => {
      const message = await g.bob.room.send({ text: "bonjour Alice" });
      const received = await g.alice.room.receive(message);

      expect(received.content).toEqual({ text: "bonjour Alice" });
      expect(received.senderIndex).toBe(1);
    });

    it("produit un message privé MLS qui n'expose que le groupe et l'epoch", async () => {
      const secret = "texte-confidentiel-poc-005";
      const message = await g.alice.room.send({ text: secret });
      const decoded = decode(mlsMessageDecoder, message.slice())! as unknown as {
        wireformat: number;
        privateMessage: { groupId: Uint8Array; epoch: bigint };
      };

      expect(decoded.wireformat).toBe(wireformats.mls_private_message);
      expect(hex(decoded.privateMessage.groupId)).toBe(hex(g.alice.room.groupId));
      expect(decoded.privateMessage.epoch).toBe(1n);
      expect(contains(message, text(secret))).toBe(false);
      expect(contains(message, text("alice"))).toBe(false);
    });

    it("chiffre différemment deux envois d'un même clair", async () => {
      const first = await g.alice.room.send({ text: "identique" });
      const second = await g.alice.room.send({ text: "identique" });

      expect(hex(first)).not.toBe(hex(second));
      expect((await g.bob.room.receive(first)).content).toEqual({ text: "identique" });
      expect((await g.bob.room.receive(second)).content).toEqual({ text: "identique" });
    });

    it("transporte les données authentifiées, vides par défaut", async () => {
      const withAad = await g.alice.room.send(
        { text: "aad" },
        { authenticatedData: new Uint8Array([1, 2, 3]) },
      );
      const received = await g.bob.room.receive(withAad);
      expect(Array.from(received.authenticatedData ?? [])).toEqual([1, 2, 3]);

      const without = await g.bob.room.receive(await g.alice.room.send({ text: "sans aad" }));
      expect(without.authenticatedData?.length ?? 0).toBe(0);
    });

    it.each([
      ["vide", { text: "" }],
      ["sans texte", {}],
      ["unicode et emoji", { text: "Ça va ? 你好 🌍🔐 — ñ" }],
      ["multiligne", { text: "ligne 1\nligne 2\r\n\ttabulation" }],
      ["guillemets et JSON imbriqué", { text: '{"a":"b"} \\" \\n' }],
      ["100 Kio", { text: "x".repeat(100_000) }],
    ])("transmet fidèlement un contenu %s", async (_label, content) => {
      const received = await g.bob.room.receive(await g.alice.room.send(content));
      expect(received.content).toEqual(content);
    });

    it("regroupe les petits messages dans une même taille (padding)", async () => {
      const sizes = await Promise.all(
        [0, 1, 10, 100].map(async (n) => (await g.alice.room.send({ text: "a".repeat(n) })).length),
      );
      expect(new Set(sizes).size).toBe(1);

      const large = (await g.alice.room.send({ text: "a".repeat(1000) })).length;
      expect(large).toBeGreaterThan(sizes[0]!);
    });

    it("échange 20 messages dans l'ordre, dans les deux sens", async () => {
      for (let i = 0; i < 20; i++) {
        const [from, to] = i % 2 === 0 ? [g.alice, g.bob] : [g.bob, g.alice];
        const received = await to.room.receive(await from.room.send({ text: `message ${i}` }));
        expect(received.content).toEqual({ text: `message ${i}` });
      }
    });

    it("ne change ni l'epoch ni la composition du groupe", () => {
      expect(g.alice.room.epoch).toBe(1n);
      expect(g.bob.room.epoch).toBe(1n);
      expect(g.alice.room.memberCount).toBe(2);
      expect(g.bob.room.memberCount).toBe(2);
    });
  });

  // -------------------------------------------------------------------------

  describe("persistance", () => {
    it("fait avancer et persiste l'état à chaque envoi et chaque réception", async () => {
      const g = await group();
      const aliceBefore = stateOf(g.alice);
      const bobBefore = stateOf(g.bob);

      const message = await g.alice.room.send({ text: "x" });
      const aliceAfter = stateOf(g.alice);
      expect(aliceAfter).not.toBe(aliceBefore);
      expect(g.alice.db.get(g.alice.room.groupId)!.epoch).toBe(1n);

      await g.bob.room.receive(message);
      expect(stateOf(g.bob)).not.toBe(bobBefore);

      await g.alice.room.send({ text: "y" });
      expect(stateOf(g.alice)).not.toBe(aliceAfter);
    });

    it("ne modifie pas les octets du message reçu ni les données authentifiées fournies", async () => {
      const g = await group();
      const aad = new Uint8Array([9, 8, 7]);
      const message = await g.alice.room.send({ text: "stable" }, { authenticatedData: aad });
      const before = { message: hex(message), aad: hex(aad) };

      await g.bob.room.receive(message);

      expect(hex(message)).toBe(before.message);
      expect(hex(aad)).toBe(before.aad);
    });

    it("sérialise des envois concurrents : tous réussissent et sont lisibles dans l'ordre", async () => {
      const g = await group();

      const messages = await Promise.all(
        ["un", "deux", "trois"].map((t) => g.alice.room.send({ text: t })),
      );

      const read: unknown[] = [];
      for (const message of messages) read.push((await g.bob.room.receive(message)).content);
      expect(read).toEqual([{ text: "un" }, { text: "deux" }, { text: "trois" }]);
    });
  });

  // -------------------------------------------------------------------------

  describe("trois membres", () => {
    it("lit chaque message chez les deux autres, avec le bon indice d'émetteur", async () => {
      const g = await group([bob, carol]);
      const [b, c] = g.members as [(typeof g)["bob"], (typeof g)["bob"]];
      const sides = [g.alice, b, c];

      for (const [sender, from] of sides.entries()) {
        const message = await from.room.send({ text: `de ${sender}` });
        for (const [receiver, to] of sides.entries()) {
          if (receiver === sender) continue;
          const received = await to.room.receive(message.slice());
          expect(received.content).toEqual({ text: `de ${sender}` });
          expect(received.senderIndex).toBe(sender);
        }
      }
    });
  });

  // -------------------------------------------------------------------------

  describe("messages refusés (l'état ne doit pas changer)", () => {
    it("refuse le rejeu d'un message déjà lu", async () => {
      const g = await group();
      const message = await g.alice.room.send({ text: "une seule fois" });
      await g.bob.room.receive(message);
      const before = stateOf(g.bob);

      const result = await outcome(g.bob.room.receive(message));

      expect(result.ok).toBe(false);
      expect(stateOf(g.bob)).toBe(before);
    });

    it("refuse que l'émetteur relise son propre message", async () => {
      const g = await group();
      const message = await g.alice.room.send({ text: "pour Bob seulement" });
      const before = stateOf(g.alice);

      expect((await outcome(g.alice.room.receive(message))).ok).toBe(false);
      expect(stateOf(g.alice)).toBe(before);
    });

    it.each([
      ["au début", () => 5],
      ["au milieu", (length: number) => Math.floor(length / 2)],
      ["à la fin", (length: number) => length - 1],
    ])("refuse un message altéré %s, puis lit toujours l'original", async (_label, position) => {
      const g = await group();
      const message = await g.alice.room.send({ text: "intègre" });
      const tampered = message.slice();
      tampered[position(tampered.length)]! ^= 1;
      const before = stateOf(g.bob);

      expect((await outcome(g.bob.room.receive(tampered))).ok).toBe(false);
      expect(stateOf(g.bob)).toBe(before);

      expect((await g.bob.room.receive(message)).content).toEqual({ text: "intègre" });
    });

    it("refuse des octets qui ne sont pas un message MLS", async () => {
      const g = await group();
      const before = stateOf(g.bob);

      for (const garbage of [new Uint8Array([1, 2, 3]), new Uint8Array(0)]) {
        const result = await outcome(g.bob.room.receive(garbage));
        expect(result.ok).toBe(false);
        if (!result.ok) expect(roomErrorCode(result.cause)).toBe("INVALID_INPUT");
      }
      expect(stateOf(g.bob)).toBe(before);
    });

    it("refuse un Welcome présenté comme un message", async () => {
      const g = await group();
      const { store } = memoryStore();
      const room = await TsMlsEngineAdapter.open({ impl: alice, store });
      await room.createGroup();
      const { welcome } = await room.addMembers((await carol.generateKeyPackage()).publicPackage);

      const result = await outcome(g.bob.room.receive(welcome!));
      expect(result.ok).toBe(false);
      if (!result.ok) expect(roomErrorCode(result.cause)).toBe("INVALID_INPUT");
    });

    it("refuse un message d'un autre groupe", async () => {
      const g = await group();
      const other = await group();
      const foreign = await other.alice.room.send({ text: "ailleurs" });
      const before = stateOf(g.bob);

      expect((await outcome(g.bob.room.receive(foreign))).ok).toBe(false);
      expect(stateOf(g.bob)).toBe(before);
    });

    it("rend illisible pour Bob un message envoyé avant son ajout (epoch 0)", async () => {
      const { store } = memoryStore();
      const aliceRoom = await TsMlsEngineAdapter.open({ impl: alice, store });
      await aliceRoom.createGroup();
      const beforeBob = await aliceRoom.send({ text: "avant Bob" });

      const bobKp = await bob.generateKeyPackage();
      const { welcome } = await aliceRoom.addMembers(bobKp.publicPackage);
      await aliceRoom.confirm();
      const m = memoryStore();
      const bobRoom = await TsMlsEngineAdapter.open({ impl: bob, store: m.store });
      await bobRoom.joinGroup({ welcome: welcome!, keyPackage: bobKp });
      const before = hex(m.db.get(bobRoom.groupId)!.state);

      expect((await outcome(bobRoom.receive(beforeBob))).ok).toBe(false);
      expect(hex(m.db.get(bobRoom.groupId)!.state)).toBe(before);
    });

    it("refuse un message d'un epoch futur (commit non reçu) sans changer d'état", async () => {
      const g = await group();
      await g.alice.room.addMembers((await carol.generateKeyPackage()).publicPackage);
      await g.alice.room.confirm();
      const future = await g.alice.room.send({ text: "epoch 2" });
      const before = stateOf(g.bob);

      expect((await outcome(g.bob.room.receive(future))).ok).toBe(false);
      expect(g.bob.room.epoch).toBe(1n);
      expect(stateOf(g.bob)).toBe(before);
    });
  });

  // -------------------------------------------------------------------------

  describe("contenu reçu non conforme (membre malveillant)", () => {
    /** Forge un message chiffré valide dont le clair est arbitraire (le moteur n'y touche pas). */
    async function forge(g: Awaited<ReturnType<typeof group>>, plaintext: string) {
      const snapshot = g.alice.db.get(g.alice.room.groupId)!;
      const state = decode(clientStateDecoder, snapshot.state.slice())!;
      const forged = await createApplicationMessage({
        context: alice.context(),
        state,
        message: text(plaintext),
      });
      return encode(mlsMessageEncoder, forged.message);
    }

    it.each([
      ["JSON invalide", "pas du json"],
      ["null", "null"],
      ["un nombre", "42"],
      ["une chaîne", '"texte"'],
      ["un tableau", "[1]"],
      ["un texte non textuel", '{"text":5}'],
    ])("refuse un clair qui est %s", async (_label, plaintext) => {
      const g = await group();
      const forged = await forge(g, plaintext);
      const before = stateOf(g.bob);

      const result = await outcome(g.bob.room.receive(forged));

      expect(result.ok, "le contenu non conforme a été accepté").toBe(false);
      if (!result.ok) expect(roomErrorCode(result.cause)).toBe("INVALID_INPUT");
      expect(stateOf(g.bob)).toBe(before);
    });

    it("lit encore le message suivant après un message refusé", async () => {
      const g = await group();
      const forged = await forge(g, "pas du json");
      await outcome(g.bob.room.receive(forged));

      const next = await g.alice.room.send({ text: "toujours là" });
      expect((await g.bob.room.receive(next)).content).toEqual({ text: "toujours là" });
    });
  });

  // -------------------------------------------------------------------------

  describe("défaillance du stockage", () => {
    it("n'expose aucun message si l'écriture échoue à l'envoi, puis permet de réessayer", async () => {
      let fail = false;
      const g = await group([bob], { aliceFailWrites: () => fail });
      const before = stateOf(g.alice);

      fail = true;
      const failed = await outcome(g.alice.room.send({ text: "perdu" }));
      expect(failed.ok).toBe(false);
      expect(stateOf(g.alice)).toBe(before);

      fail = false;
      const message = await g.alice.room.send({ text: "retenté" });
      expect((await g.bob.room.receive(message)).content).toEqual({ text: "retenté" });
    });

    it("garde l'état si l'écriture échoue à la réception, puis relit le même message", async () => {
      let fail = false;
      const g = await group([bob], { othersFailWrites: () => fail });
      const message = await g.alice.room.send({ text: "à relire" });
      const before = stateOf(g.bob);

      fail = true;
      expect((await outcome(g.bob.room.receive(message))).ok).toBe(false);
      expect(stateOf(g.bob)).toBe(before);

      fail = false;
      expect((await g.bob.room.receive(message)).content).toEqual({ text: "à relire" });
    });
  });
});
