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
  makeCustomExtension,
  mlsMessageDecoder,
  mlsMessageEncoder,
  privateKeyPackageDecoder,
  processKeyPackage,
  processMessage,
  wireformats,
  zeroOutUint8Array,
  type ClientState,
  type CreateCommitResult,
  type IncomingMessageCallback,
} from "ts-mls";
import {
  MlsEngineAdapter,
  RoomError,
  type MlsEngineAdapterEngineCommit,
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
    return this.withClientState(state, async (client) =>
      // ts-mls génère automatiquement un UpdatePath pour une proposition
      // `remove` (contrairement aux propositions `add`, `psk` et `reinit`).
      this.commitOf(
        await createCommit({
          context: this.impl.context(),
          state: client,
          extraProposals: [
            { proposalType: defaultProposalTypes.remove, remove: { removed: memberIndex } },
          ],
        }),
      ),
    );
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
          next: this.stepOf(client),
          content: {},
        };
      }

      const result = await processMessage({
        context: this.impl.context(),
        state: client,
        message,
        callback: this.incomingPolicy(client, policy),
      });
      const next = this.stepOf(result.newState);
      result.consumed.forEach(zeroOutUint8Array);

      if (result.kind === "applicationMessage") {
        return {
          kind: "application" as const,
          content: parseContent(result.message),
          authenticatedData: result.aad.slice(),
          senderIndex: result.senderLeafIndex,
          rejected: false,
          next,
        };
      }

      return {
        // Un message de handshake qui change d'epoch est un commit, sinon un proposal.
        kind:
          result.newState.groupContext.epoch > client.groupContext.epoch
            ? ("commit" as const)
            : ("proposal" as const),
        authenticatedData: result.aad.slice(),
        senderIndex: result.senderLeafIndex,
        rejected: result.actionTaken === "reject",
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
    for (const commit of ordered) received.push(await this.receive(commit.bytes));

    return received;
  }

  // =========================================================================
  // Interne
  // =========================================================================

  private stepOf(client: ClientState): MlsEngineAdapterSnapshot {
    return {
      engine: this.engine,
      groupId: client.groupContext.groupId.slice(),
      epoch: client.groupContext.epoch,
      kind: readKind(client),
      memberCount: getGroupMembers(client).length,
      state: encode(clientStateEncoder, client),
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

  /** Refuse tout message qui ferait dépasser `policy.maxMembers`. */
  private incomingPolicy(
    client: ClientState,
    policy: MlsEngineAdapterReceivePolicy,
  ): IncomingMessageCallback | undefined {
    const { maxMembers } = policy;
    if (maxMembers === undefined) return undefined;

    const members = getGroupMembers(client).length;
    return (incoming) => {
      const proposals = incoming.kind === "commit" ? incoming.proposals : [incoming.proposal];
      const adds = proposals.filter(
        (p) => p.proposal.proposalType === defaultProposalTypes.add,
      ).length;
      return members + adds > maxMembers ? "reject" : "accept";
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
