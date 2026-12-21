import {
  clientStateDecoder,
  clientStateEncoder,
  createApplicationMessage,
  createCommit,
  createGroup,
  contentTypes,
  defaultProposalTypes,
  encode,
  getGroupMembers,
  joinGroup,
  keyPackageDecoder,
  leafNodeSources,
  makeCustomExtension,
  mlsMessageDecoder,
  mlsMessageEncoder,
  nodeTypes,
  privateKeyPackageDecoder,
  processKeyPackage,
  processMessage,
  wireformats,
  zeroOutUint8Array,
  type ClientState,
  type CreateCommitResult,
  type IncomingMessageCallback,
  type LeafNode,
} from "ts-mls";
import {
  MlsEngineAdapter,
  RoomError,
  type MlsEngineAdapterEngineCommit,
  type MlsEngineAdapterMember,
  type MlsEngineAdapterReceive,
  type MlsEngineAdapterOptions,
  type MlsEngineAdapterReceived,
  type MlsEngineAdapterReceivePolicy,
  type MlsEngineAdapterSnapshot,
  type RoomKind,
} from "../mls-engine-adapter.js";
import {
  assertKeyPackageConsistent,
  clearPrivateKeyPackage,
  decodeOrThrow,
  KIND_EXTENSION,
  readKind,
  TS_MLS_ENGINE_VERSION,
  type TsMlsImpl,
} from "./ts-mls-engine-impl.js";
import type { MlsKeyPackage } from "../mls-engine-impl.js";

export interface TsMlsEngineAdapterOptions {
  readonly impl: TsMlsImpl;
}

/**
 * Décode le clair d'un message d'application. Il vient d'un autre membre : rien n'est présumé.
 * (À faire évoluer avec le support des audios et documents.)
 */
function parseContent(bytes: Uint8Array): { text?: string } {
  let value: unknown;

  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (cause) {
    throw new RoomError("INVALID_INPUT", "Contenu du message illisible", { cause });
  }

  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new RoomError("INVALID_INPUT", "Le contenu du message doit être un objet");
  }

  const { text } = value as { text?: unknown };

  if (text !== undefined && typeof text !== "string") {
    throw new RoomError("INVALID_INPUT", "Le champ « text » doit être une chaîne");
  }

  return value as { text?: string };
}

/** La feuille d'un membre (indice de feuille, pas de nœud), ou `undefined` si elle est vide. */
function leafIn(tree: ClientState["ratchetTree"], leafIndex: number): LeafNode | undefined {
  const node = tree[leafIndex * 2];
  return node?.nodeType === nodeTypes.leaf ? node.leaf : undefined;
}

const leafAt = (client: ClientState, leafIndex: number) => leafIn(client.ratchetTree, leafIndex);

const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((byte, i) => byte === b[i]);

/** Refuse d'avance un retrait que le moteur rejetterait avec une erreur brute. */
function assertRemovable(client: ClientState, memberIndex: number): void {
  if (memberIndex === Number(client.privatePath.leafIndex)) {
    throw new RoomError("INVALID_INPUT", "Un membre ne peut pas se retirer lui-même");
  }
  if (!leafAt(client, memberIndex)) {
    throw new RoomError("INVALID_INPUT", `Aucun membre à l'indice ${memberIndex}`);
  }
}

/**
 * Vérifie, sur l'état résultant, qu'un commit de retrait a bien été appliqué AVEC un UpdatePath.
 * Sans chemin, l'émetteur ne renouvelle pas ses clés et le membre retiré pourrait en dériver
 * les secrets de l'epoch suivante. Le moteur doit déjà l'interdire ; ce contrôle ne dépend pas
 * de lui et détecte une régression, à l'émission comme à la réception.
 */
export function assertRemovalApplied(
  before: ClientState,
  after: ClientState,
  senderIndex: number,
  removed: readonly number[],
): void {
  const fail = (why: string) => new RoomError("ENGINE_FAILURE", `Retrait non conforme : ${why}`);

  if (after.groupContext.epoch !== before.groupContext.epoch + 1n) {
    throw fail("l'epoch n'a pas avancé");
  }
  for (const index of removed) {
    if (leafAt(after, index)) throw fail(`le membre ${index} est toujours dans l'arbre`);
  }

  const previous = leafAt(before, senderIndex);
  const current = leafAt(after, senderIndex);
  if (!previous || !current) throw fail("feuille de l'émetteur introuvable");
  if (
    current.leafNodeSource !== leafNodeSources.commit ||
    sameBytes(previous.hpkePublicKey, current.hpkePublicKey)
  ) {
    throw fail("pas d'UpdatePath : les clés de l'émetteur n'ont pas été renouvelées");
  }
}

/**
 * Un message d'une ancienne epoch (livraison tardive) n'est accepté que si son émetteur est
 * toujours le même membre : même feuille, même clé de signature. Sinon il a été retiré, et il
 * peut avoir écrit APRÈS son retrait avec les clés qu'il a gardées de l'epoch du message. Sans
 * ce contrôle, `senderIndex` serait même attribué au membre qui a repris son indice.
 */
function senderStillMember(
  client: ClientState,
  messageEpoch: bigint,
  senderIndex: number,
): boolean {
  if (messageEpoch >= client.groupContext.epoch) return true;

  const past = client.historicalReceiverData.get(messageEpoch)?.ratchetTree;
  const then = past && leafIn(past, senderIndex);
  const now = leafAt(client, senderIndex);
  return !!then && !!now && sameBytes(then.signaturePublicKey, now.signaturePublicKey);
}

/** Ce que la politique a observé dans un commit reçu. */
interface SeenCommit {
  sender?: number;
  removed: number[];
}

export class TsMlsEngineAdapter extends MlsEngineAdapter {
  public engine = { name: "ts-mls", version: TS_MLS_ENGINE_VERSION };

  private constructor(
    public readonly impl: TsMlsImpl,
    public readonly store: MlsEngineAdapterOptions["store"],
  ) {
    super(impl, store);
  }

  static async open({ impl, store }: MlsEngineAdapterOptions & TsMlsEngineAdapterOptions) {
    return new TsMlsEngineAdapter(impl, store);
  }

  // static restore() {}

  /** Room restaurée depuis un snapshot produit par `snapshot()`. */
  public static async restore(
    groupId: Uint8Array,
    options: MlsEngineAdapterOptions & TsMlsEngineAdapterOptions,
  ): Promise<TsMlsEngineAdapter> {
    const room = await TsMlsEngineAdapter.open(options);
    await room.restoreSnapshot(groupId);

    return room;
  }

  protected override async engineCreate(input: {
    groupId: Uint8Array;
    kind: RoomKind;
    keyPackage: MlsKeyPackage;
  }): Promise<MlsEngineAdapterSnapshot> {
    const publicPackage = decodeOrThrow(
      keyPackageDecoder,
      input.keyPackage.publicPackage,
      "KeyPackage public",
    );
    const privatePackage = decodeOrThrow(
      privateKeyPackageDecoder,
      input.keyPackage.privatePackage,
      "KeyPackage privé",
    );

    try {
      await assertKeyPackageConsistent(this.impl.impl, publicPackage, privatePackage);

      const state = await createGroup({
        context: this.impl.context(),
        groupId: input.groupId.slice(),
        keyPackage: publicPackage,
        privateKeyPackage: privatePackage,
        extensions: [
          makeCustomExtension({
            extensionType: KIND_EXTENSION,
            extensionData: new TextEncoder().encode(JSON.stringify({ kind: input.kind })),
          }),
        ],
      });
      return this.stepOf(state);
    } finally {
      clearPrivateKeyPackage(privatePackage);
    }
  }

  protected override engineAddMembers(
    state: Uint8Array,
    publicKeyPackages: Uint8Array[],
  ): Promise<MlsEngineAdapterEngineCommit> {
    return this.withClientState(state, async (client) => {
      const context = this.impl.context();

      const proposals = [];
      for (const bytes of publicKeyPackages) {
        const keyPackage = decodeOrThrow(keyPackageDecoder, bytes, "KeyPackage");
        proposals.push(await processKeyPackage({ context, state: client, keyPackage }));
      }

      const result = await createCommit({
        context,
        state: client,
        extraProposals: proposals,
        ratchetTreeExtension: true,
      });
      if (!result.welcome) {
        throw new RoomError("ENGINE_FAILURE", "ts-mls n'a produit aucun Welcome");
      }

      return this.commitOf(result, encode(mlsMessageEncoder, result.welcome));
    });
  }

  protected override async engineJoin(input: {
    welcome: Uint8Array;
    keyPackage: MlsKeyPackage;
  }): Promise<MlsEngineAdapterSnapshot> {
    const message = decodeOrThrow(mlsMessageDecoder, input.welcome, "Welcome");

    if (message.wireformat !== wireformats.mls_welcome) {
      throw new RoomError("INVALID_INPUT", "Le message fourni n'est pas un Welcome MLS");
    }

    const publicPackage = decodeOrThrow(
      keyPackageDecoder,
      input.keyPackage.publicPackage,
      "KeyPackage public",
    );
    const privatePackage = decodeOrThrow(
      privateKeyPackageDecoder,
      input.keyPackage.privatePackage,
      "KeyPackage privé",
    );

    try {
      await assertKeyPackageConsistent(this.impl.impl, publicPackage, privatePackage);

      // Le ratchet tree est dans le Welcome (ratchetTreeExtension: true côté émetteur).
      const state = await joinGroup({
        context: this.impl.context(),
        welcome: message.welcome,
        keyPackage: publicPackage,
        privateKeys: privatePackage,
      });
      return this.stepOf(state);
    } finally {
      clearPrivateKeyPackage(privatePackage);
    }
  }

  protected override engineRemoveMember(
    state: Uint8Array,
    memberIndex: number,
  ): Promise<MlsEngineAdapterEngineCommit> {
    return this.withClientState(state, async (client) => {
      assertRemovable(client, memberIndex);

      // ts-mls génère automatiquement un UpdatePath pour une proposition
      // `remove` (contrairement aux propositions `add`, `psk` et `reinit`).
      const result = await createCommit({
        context: this.impl.context(),
        state: client,
        extraProposals: [
          { proposalType: defaultProposalTypes.remove, remove: { removed: memberIndex } },
        ],
      });
      // Le moteur n'est pas cru sur parole : on vérifie que le chemin a bien été appliqué.
      assertRemovalApplied(client, result.newState, Number(client.privatePath.leafIndex), [
        memberIndex,
      ]);

      return this.commitOf(result);
    });
  }

  protected override engineMembers(state: Uint8Array): Promise<MlsEngineAdapterMember[]> {
    return this.withClientState(state, async (client) => {
      const members: MlsEngineAdapterMember[] = [];
      for (let index = 0; index * 2 < client.ratchetTree.length; index++) {
        const leaf = leafAt(client, index);
        if (!leaf) continue;
        const { identity } = leaf.credential as { identity?: Uint8Array };
        members.push({ index, identity: identity?.slice() ?? new Uint8Array(0) });
      }
      return members;
    });
  }

  protected override engineUpdate(state: Uint8Array): Promise<MlsEngineAdapterEngineCommit> {
    return this.withClientState(state, async (client) =>
      // Un commit vide renouvelle les clés de l'émetteur.
      this.commitOf(await createCommit({ context: this.impl.context(), state: client })),
    );
  }

  protected override engineEncrypt(
    state: Uint8Array,
    content: Uint8Array,
    authenticatedData?: Uint8Array,
  ): Promise<{ message: Uint8Array; next: MlsEngineAdapterSnapshot }> {
    return this.withClientState(state, async (client) => {
      const result = await createApplicationMessage({
        context: this.impl.context(),
        state: client,
        message: content,
        authenticatedData,
      });

      const message = encode(mlsMessageEncoder, result.message);
      const next = this.stepOf(result.newState);
      result.consumed.forEach(zeroOutUint8Array);
      return { message, next };
    });
  }

  protected override engineReceive(
    state: Uint8Array,
    messageBytes: Uint8Array,
    policy: MlsEngineAdapterReceivePolicy,
  ): Promise<MlsEngineAdapterReceive> {
    return this.withClientState(state, async (client) => {
      const message = decodeOrThrow(mlsMessageDecoder, messageBytes, "Message MLS");
      if (
        message.wireformat !== wireformats.mls_private_message &&
        message.wireformat !== wireformats.mls_public_message
      ) {
        throw new RoomError(
          "INVALID_INPUT",
          "Seuls les messages privés et publics se traitent ici",
        );
      }

      // Un commit ne peut pas être appliqué hors ordre : il faut d'abord
      // recevoir les commits intermédiaires. Un commit d'une ancienne epoch
      // est un replay tardif. Dans les deux cas, on l'ignore sans modifier
      // l'état afin que l'appelant puisse le remettre en file ou le supprimer.
      const envelope =
        message.wireformat === wireformats.mls_private_message
          ? {
              epoch: message.privateMessage.epoch,
              groupId: message.privateMessage.groupId,
              contentType: message.privateMessage.contentType,
              authenticatedData: message.privateMessage.authenticatedData,
            }
          : {
              epoch: message.publicMessage.content.epoch,
              groupId: message.publicMessage.content.groupId,
              contentType: message.publicMessage.content.contentType,
              authenticatedData: message.publicMessage.content.authenticatedData,
            };
      const sameGroup =
        envelope.groupId.length === client.groupContext.groupId.length &&
        envelope.groupId.every((byte, index) => byte === client.groupContext.groupId[index]);

      if (
        sameGroup &&
        envelope.contentType === contentTypes.commit &&
        envelope.epoch !== client.groupContext.epoch
      ) {
        return {
          kind: "commit" as const,
          authenticatedData: envelope.authenticatedData.slice(),
          rejected: true,
          reason:
            envelope.epoch < client.groupContext.epoch ? ("stale" as const) : ("future" as const),
          removed: false,
          next: this.stepOf(client),
          content: {},
        };
      }

      const seen: SeenCommit = { removed: [] };
      const result = await processMessage({
        context: this.impl.context(),
        state: client,
        message,
        callback: this.incomingPolicy(client, policy, seen),
      });
      const next = this.stepOf(result.newState);
      result.consumed.forEach(zeroOutUint8Array);

      if (result.kind === "applicationMessage") {
        if (!senderStillMember(client, envelope.epoch, Number(result.senderLeafIndex))) {
          // La clé du message est consommée (`next`) ; aucun contenu ni émetteur n'est exposé.
          return {
            kind: "application" as const,
            authenticatedData: result.aad.slice(),
            rejected: true,
            reason: "sender-removed" as const,
            removed: false,
            next,
            content: {},
          };
        }

        return {
          kind: "application" as const,
          content: parseContent(result.message),
          authenticatedData: result.aad.slice(),
          senderIndex: result.senderLeafIndex,
          rejected: false,
          removed: false,
          next,
        };
      }

      const removed = result.newState.groupActiveState.kind === "removedFromGroup";
      if (
        !removed &&
        result.actionTaken !== "reject" &&
        seen.removed.length > 0 &&
        seen.sender !== undefined
      ) {
        assertRemovalApplied(client, result.newState, seen.sender, seen.removed);
      }

      return {
        // Un message de handshake qui change d'epoch est un commit, sinon un proposal.
        kind:
          removed || result.newState.groupContext.epoch > client.groupContext.epoch
            ? ("commit" as const)
            : ("proposal" as const),
        authenticatedData: result.aad.slice(),
        senderIndex: result.senderLeafIndex,
        rejected: result.actionTaken === "reject",
        ...(result.actionTaken === "reject" ? { reason: "policy" as const } : {}),
        removed,
        next,
        content: {},
      };
    });
  }

  /**
   * Rattrape plusieurs epochs à partir de commits éventuellement reçus dans
   * le désordre. Les commits sont appliqués dans l'ordre de leur epoch.
   */
  protected override async engineCatchUp(
    commits: readonly Uint8Array[],
  ): Promise<MlsEngineAdapterReceived[]> {
    const ordered = commits.map((bytes, index) => {
      const message = decodeOrThrow(mlsMessageDecoder, bytes.slice(), "Commit MLS");

      if (
        message.wireformat !== wireformats.mls_private_message &&
        message.wireformat !== wireformats.mls_public_message
      ) {
        throw new RoomError("INVALID_INPUT", "Le rattrapage attend uniquement des commits MLS");
      }

      const epoch =
        message.wireformat === wireformats.mls_private_message
          ? message.privateMessage.epoch
          : message.publicMessage.content.epoch;
      const contentType =
        message.wireformat === wireformats.mls_private_message
          ? message.privateMessage.contentType
          : message.publicMessage.content.contentType;

      if (contentType !== contentTypes.commit) {
        throw new RoomError("INVALID_INPUT", "Le rattrapage attend uniquement des commits MLS");
      }

      return { bytes: bytes.slice(), epoch, index };
    });

    ordered.sort((a, b) => (a.epoch < b.epoch ? -1 : a.epoch > b.epoch ? 1 : a.index - b.index));

    const received: MlsEngineAdapterReceived[] = [];
    for (const commit of ordered) {
      const result = await this.receiveNow(commit.bytes);
      received.push(result);
      // Retiré du groupe : les commits suivants ne le concernent plus.
      if (result.removed) break;
    }

    return received;
  }

  // =========================================================================
  // Interne
  // =========================================================================

  private stepOf(client: ClientState): MlsEngineAdapterSnapshot {
    const removed = client.groupActiveState.kind === "removedFromGroup";

    return {
      engine: this.engine,
      groupId: client.groupContext.groupId.slice(),
      epoch: client.groupContext.epoch,
      kind: readKind(client),
      memberCount: getGroupMembers(client).length,
      // Un membre retiré ne garde aucun secret du groupe.
      ...(removed
        ? { removed: true, state: new Uint8Array(0) }
        : { state: encode(clientStateEncoder, client) }),
    };
  }

  /** Sérialise les deux issues d'un commit, puis efface les secrets consommés. */
  private commitOf(result: CreateCommitResult, welcome?: Uint8Array): MlsEngineAdapterEngineCommit {
    const commit = {
      commit: encode(mlsMessageEncoder, result.commit),
      welcome,
      onAccept: this.stepOf(result.newState),
      onReject: this.stepOf(result.newStateOnReject),
    };

    result.consumed.forEach(zeroOutUint8Array);
    result.consumedOnReject.forEach(zeroOutUint8Array);

    return commit;
  }

  /**
   * Applique la politique de la room aux messages reçus (taille maximale, retraits interdits)
   * et note, pour un commit, qui l'a émis et qui il retire.
   */
  private incomingPolicy(
    client: ClientState,
    policy: MlsEngineAdapterReceivePolicy,
    seen: SeenCommit,
  ): IncomingMessageCallback {
    const members = getGroupMembers(client).length;

    return (incoming) => {
      const proposals = incoming.kind === "commit" ? incoming.proposals : [incoming.proposal];
      const adds = proposals.filter(
        (p) => p.proposal.proposalType === defaultProposalTypes.add,
      ).length;
      const removals = proposals.flatMap(({ proposal }) =>
        "remove" in proposal ? [Number(proposal.remove.removed)] : [],
      );

      if (policy.maxMembers !== undefined && members + adds > policy.maxMembers) return "reject";
      if (policy.allowRemove === false && removals.length > 0) return "reject";

      if (incoming.kind === "commit") {
        seen.sender =
          incoming.senderLeafIndex === undefined ? undefined : Number(incoming.senderLeafIndex);
        seen.removed = removals;
      }
      return "accept";
    };
  }

  /**
   * Décode l'état sur une COPIE : les buffers de ts-mls peuvent référencer
   * l'entrée, et on met ensuite les secrets consommés à zéro. Sans copie, on
   * corromprait l'état que la room détient encore (utile si le commit est refusé).
   */
  private async withClientState<T>(
    state: Uint8Array,
    fn: (client: ClientState) => Promise<T>,
  ): Promise<T> {
    const copy = state.slice();

    try {
      return await fn(decodeOrThrow(clientStateDecoder, copy, "État du groupe"));
    } finally {
      zeroOutUint8Array(copy);
    }
  }
}
