/**
 * POC-007 — Défense en profondeur contre un moteur qui n'exigerait plus l'UpdatePath.
 *
 * Ces tests tournent contre une copie vulnérable de ts-mls (voir build-vulnerable-ts-mls.ts) :
 * un retrait sans chemin y est produit ET accepté. L'adaptateur doit le refuser quand même.
 * Lancer avec : pnpm test:vulnerable
 */
import {
  clientStateDecoder,
  createCommit,
  decode,
  defaultProposalTypes,
  encode,
  mlsMessageDecoder,
  mlsMessageEncoder,
  unsafeTestingAuthenticationService,
  type ClientState,
} from "ts-mls";
import { beforeAll, describe, expect, it } from "vitest";

import { BytesKeyedStore } from "../src/memory.js";
import {
  RoomError,
  type MlsEngineAdapterOptions,
  type MlsEngineAdapterSnapshot,
} from "../src/mls-engine-adapter.js";
import { TsMlsImpl } from "../src/ts-mls/ts-mls-engine-impl.js";
import { TsMlsEngineAdapter } from "../src/ts-mls/ts-mls-engine-adapter.js";

type Side = {
  room: TsMlsEngineAdapter;
  db: BytesKeyedStore<MlsEngineAdapterSnapshot>;
};

function memoryStore() {
  const db = new BytesKeyedStore<MlsEngineAdapterSnapshot>();
  const store: MlsEngineAdapterOptions["store"] = {
    snapshot: {
      read: (groupId) => db.get(groupId),
      write: (snapshot) => {
        db.set(snapshot.groupId, snapshot);
      },
    },
  };
  return { db, store };
}

const hex = (bytes: Uint8Array) => Buffer.from(bytes).toString("hex");
const bytesOf = (side: Side) => hex(side.db.get(side.room.groupId)!.state);

async function causeOf(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return (error as { cause?: unknown }).cause;
  }
  return undefined;
}

describe("POC-007 — moteur vulnérable : l'adaptateur exige quand même l'UpdatePath", () => {
  let alice: TsMlsImpl;
  let bob: TsMlsImpl;
  let carol: TsMlsImpl;

  beforeAll(async () => {
    const auth = unsafeTestingAuthenticationService;
    alice = await TsMlsImpl.create({ authService: auth, identity: "alice" });
    bob = await TsMlsImpl.create({ authService: auth, identity: "bob" });
    carol = await TsMlsImpl.create({ authService: auth, identity: "carol" });
  });

  async function group() {
    const a = memoryStore();
    const aliceRoom = await TsMlsEngineAdapter.open({ impl: alice, store: a.store });
    await aliceRoom.createGroup();
    const keyPackages = await Promise.all([bob, carol].map((o) => o.generateKeyPackage()));
    const { welcome } = await aliceRoom.addMembers(keyPackages.map((k) => k.publicPackage));
    await aliceRoom.confirm();

    const members = await Promise.all(
      [bob, carol].map(async (impl, i) => {
        const m = memoryStore();
        const room = await TsMlsEngineAdapter.open({ impl, store: m.store });
        await room.joinGroup({ welcome: welcome!, keyPackage: keyPackages[i]! });
        return { room, db: m.db } satisfies Side;
      }),
    );
    return {
      alice: { room: aliceRoom, db: a.db } satisfies Side,
      bob: members[0]!,
      carol: members[1]!,
    };
  }

  const removalProposal = [{ proposalType: defaultProposalTypes.remove, remove: { removed: 1 } }];

  function aliceState(g: Awaited<ReturnType<typeof group>>): ClientState {
    return decode(clientStateDecoder, g.alice.db.get(g.alice.room.groupId)!.state.slice())!;
  }

  it("témoin : ce moteur produit bien un retrait SANS chemin", async () => {
    const g = await group();

    const commit = await createCommit({
      context: alice.context(),
      state: aliceState(g),
      extraProposals: removalProposal,
      wireAsPublicMessage: true, // lisible : on peut regarder si le chemin est présent
    });

    const message = decode(
      mlsMessageDecoder,
      encode(mlsMessageEncoder, commit.commit),
    )! as unknown as {
      publicMessage: { content: { commit: { path?: unknown } } };
    };
    expect(message.publicMessage.content.commit.path).toBeUndefined();
  });

  it("l'émetteur refuse de produire un retrait sans UpdatePath", async () => {
    const g = await group();
    const before = bytesOf(g.alice);

    const cause = await causeOf(g.alice.room.removeMember(1));

    expect(cause).toBeInstanceOf(RoomError);
    expect((cause as RoomError).code).toBe("ENGINE_FAILURE");
    expect((cause as RoomError).message).toMatch(/UpdatePath/);
    expect(g.alice.room.hasPendingCommit).toBe(false);
    expect(bytesOf(g.alice)).toBe(before);
  });

  it("le récepteur refuse un retrait sans UpdatePath que le moteur accepterait", async () => {
    const g = await group();
    const forged = await createCommit({
      context: alice.context(),
      state: aliceState(g),
      extraProposals: removalProposal,
    });
    const bytes = encode(mlsMessageEncoder, forged.commit);
    const before = bytesOf(g.carol);

    const cause = await causeOf(g.carol.room.receive(bytes.slice()));

    expect(cause).toBeInstanceOf(RoomError);
    expect((cause as RoomError).code).toBe("ENGINE_FAILURE");
    expect(g.carol.room.epoch).toBe(1n);
    expect(g.carol.room.memberCount).toBe(3);
    expect(bytesOf(g.carol)).toBe(before);
  });

  it("limite connue : le membre ciblé, lui, se retire — ce sont les membres restants qu'on protège", async () => {
    const g = await group();
    const forged = await createCommit({
      context: alice.context(),
      state: aliceState(g),
      extraProposals: removalProposal,
    });

    // Bob n'a plus rien à protéger : n'importe quel membre peut déjà le retirer par un commit
    // valide. Ce qui compte, c'est que Carol (ci-dessus) ne suive pas ce commit invalide.
    const received = await g.bob.room.receive(encode(mlsMessageEncoder, forged.commit));

    expect(received.removed).toBe(true);
    expect(g.bob.room.isRemoved).toBe(true);
  });

  it("le rattrapage refuse lui aussi ce retrait", async () => {
    const g = await group();
    const forged = await createCommit({
      context: alice.context(),
      state: aliceState(g),
      extraProposals: removalProposal,
    });

    const cause = await causeOf(g.carol.room.catchUp([encode(mlsMessageEncoder, forged.commit)]));

    expect((cause as RoomError).code).toBe("ENGINE_FAILURE");
    expect(g.carol.room.epoch).toBe(1n);
  });
});
