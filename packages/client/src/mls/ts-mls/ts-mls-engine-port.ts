import { DEFAULT_MLS_CIPHERSUITE } from "@unchatjs/shared";
import {
  clientStateDecoder,
  clientStateEncoder,
  contentTypes,
  createApplicationMessage,
  createCommit,
  createGroup,
  defaultProposalTypes,
  encode,
  getCiphersuiteImpl,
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
  type AuthenticationService,
  type CiphersuiteImpl,
  type ClientState,
  type CreateCommitResult,
  type IncomingMessageCallback,
} from "ts-mls";

import type {
  EngineCommitResult,
  EngineGroupState,
  EngineReceivePolicy,
  EngineReceiveResult,
  MlsEnginePort,
} from "../engine-port.js";
import { RoomError } from "../room-error.js";
import type { RoomKind, RoomMember, RoomMessageContent } from "../room-types.js";
import {
  assertAuthenticationService,
  assertKeyPackageCiphersuite,
  assertKeyPackageConsistent,
  assertRemovalApplied,
  assertRemovable,
  clearPrivateKeyPackage,
  decodeContent,
  decodeOrThrow,
  encodeContent,
  KIND_EXTENSION,
  leafAt,
  readKind,
  senderStillMember,
} from "./ts-mls-utils.js";

/** Version de ts-mls ciblée par cet adaptateur. */
export const TS_MLS_ENGINE_VERSION = "2.0.0";

export interface TsMlsEnginePortOptions {
  /** Service d'authentification des credentials MLS. */
  readonly authService: unknown;
  /** Identité locale utilisée pour les opérations de signature du moteur. */
  readonly identity: string | Uint8Array;
  readonly ciphersuite?: typeof DEFAULT_MLS_CIPHERSUITE;
}

interface SeenCommit {
  sender?: number;
  removed: number[];
}

/** Adaptateur concret de ts-mls derrière le contrat portable MlsEnginePort. */
export class TsMlsEnginePort implements MlsEnginePort {
  public readonly engine = {
    name: "ts-mls",
    version: TS_MLS_ENGINE_VERSION,
  } as const;

  private constructor(
    private readonly ciphersuite: CiphersuiteImpl,
    private readonly authService: AuthenticationService,
    private readonly identity: Uint8Array,
  ) {}

  /** Initialise une instance avec la suite MLS autorisée par le projet. */
  public static async create(options: TsMlsEnginePortOptions): Promise<TsMlsEnginePort> {
    assertAuthenticationService(options.authService);
    if (options.ciphersuite !== undefined && options.ciphersuite !== DEFAULT_MLS_CIPHERSUITE) {
      throw new RoomError("INVALID_INPUT", "La suite MLS demandée n'est pas autorisée");
    }

    const identity =
      typeof options.identity === "string"
        ? new TextEncoder().encode(options.identity)
        : options.identity.slice();
    if (identity.length === 0) {
      throw new RoomError("INVALID_INPUT", "L'identité MLS ne peut pas être vide");
    }

    const ciphersuite = await getCiphersuiteImpl(DEFAULT_MLS_CIPHERSUITE);
    return new TsMlsEnginePort(ciphersuite, options.authService, identity);
  }

  public get localIdentity(): Uint8Array {
    return this.identity.slice();
  }

  public get suite(): typeof DEFAULT_MLS_CIPHERSUITE {
    return DEFAULT_MLS_CIPHERSUITE;
  }

  public async createGroup(input: {
    readonly groupId: Uint8Array;
    readonly kind: RoomKind;
    readonly publicPackage: Uint8Array;
    readonly privatePackage: Uint8Array;
  }): Promise<EngineGroupState> {
    const publicPackage = decodeOrThrow(
      keyPackageDecoder,
      input.publicPackage,
      "KeyPackage public",
    );
    const privatePackage = decodeOrThrow(
      privateKeyPackageDecoder,
      input.privatePackage,
      "KeyPackage privé",
    );

    try {
      assertKeyPackageCiphersuite(publicPackage, this.ciphersuite);
      await assertKeyPackageConsistent(this.ciphersuite, publicPackage, privatePackage);
      const state = await createGroup({
        context: this.context(),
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
      return this.stateOf(state);
    } catch (cause) {
      throw this.engineError("Impossible de créer le groupe MLS", cause);
    } finally {
      clearPrivateKeyPackage(privatePackage);
    }
  }

  public async joinGroup(input: {
    readonly welcome: Uint8Array;
    readonly publicPackage: Uint8Array;
    readonly privatePackage: Uint8Array;
  }): Promise<EngineGroupState> {
    const message = decodeOrThrow(mlsMessageDecoder, input.welcome, "Welcome");
    if (message.wireformat !== wireformats.mls_welcome) {
      throw new RoomError("INVALID_INPUT", "Le message fourni n'est pas un Welcome MLS");
    }

    const publicPackage = decodeOrThrow(
      keyPackageDecoder,
      input.publicPackage,
      "KeyPackage public",
    );
    const privatePackage = decodeOrThrow(
      privateKeyPackageDecoder,
      input.privatePackage,
      "KeyPackage privé",
    );

    try {
      assertKeyPackageCiphersuite(publicPackage, this.ciphersuite);
      await assertKeyPackageConsistent(this.ciphersuite, publicPackage, privatePackage);
      const state = await joinGroup({
        context: this.context(),
        welcome: message.welcome,
        keyPackage: publicPackage,
        privateKeys: privatePackage,
      });
      return this.stateOf(state);
    } catch (cause) {
      throw this.engineError("Impossible de rejoindre le groupe MLS", cause);
    } finally {
      clearPrivateKeyPackage(privatePackage);
    }
  }

  public addMembers(
    engineState: Uint8Array,
    publicKeyPackages: readonly Uint8Array[],
  ): Promise<EngineCommitResult> {
    return this.withClientState(engineState, async (state) => {
      if (publicKeyPackages.length === 0) {
        throw new RoomError("INVALID_INPUT", "Aucun KeyPackage à ajouter");
      }
      const context = this.context();
      const proposals = [];
      for (const bytes of publicKeyPackages) {
        const keyPackage = decodeOrThrow(keyPackageDecoder, bytes, "KeyPackage");
        assertKeyPackageCiphersuite(keyPackage, this.ciphersuite);
        proposals.push(await processKeyPackage({ context, state, keyPackage }));
      }

      const result = await createCommit({
        context,
        state,
        extraProposals: proposals,
        ratchetTreeExtension: true,
      });
      if (!result.welcome) {
        throw new RoomError("ENGINE_FAILURE", "ts-mls n'a produit aucun Welcome");
      }
      return this.commitOf(result, encode(mlsMessageEncoder, result.welcome));
    });
  }

  public removeMember(engineState: Uint8Array, memberIndex: number): Promise<EngineCommitResult> {
    return this.withClientState(engineState, async (state) => {
      assertRemovable(state, memberIndex);
      const result = await createCommit({
        context: this.context(),
        state,
        extraProposals: [
          { proposalType: defaultProposalTypes.remove, remove: { removed: memberIndex } },
        ],
      });
      assertRemovalApplied(state, result.newState, Number(state.privatePath.leafIndex), [
        memberIndex,
      ]);
      return this.commitOf(result);
    });
  }

  public update(engineState: Uint8Array): Promise<EngineCommitResult> {
    return this.withClientState(engineState, async (state) =>
      this.commitOf(await createCommit({ context: this.context(), state })),
    );
  }

  public members(engineState: Uint8Array): Promise<readonly RoomMember[]> {
    return this.withClientState(engineState, async (state) => {
      const members: RoomMember[] = [];
      for (let index = 0; index * 2 < state.ratchetTree.length; index += 1) {
        const leaf = leafAt(state, index);
        if (!leaf) {
          continue;
        }
        const credential = leaf.credential as { identity?: Uint8Array };
        members.push({
          index,
          identity: credential.identity?.slice() ?? new Uint8Array(0),
        });
      }
      return members;
    });
  }

  public encrypt(
    engineState: Uint8Array,
    content: RoomMessageContent,
    authenticatedData?: Uint8Array,
  ): Promise<{ readonly message: Uint8Array; readonly next: EngineGroupState }> {
    return this.withClientState(engineState, async (state) => {
      const input = encodeContent(content);
      const result = await createApplicationMessage({
        context: this.context(),
        state,
        message: input,
        ...(authenticatedData === undefined
          ? {}
          : { authenticatedData: authenticatedData.slice() }),
      });
      const message = encode(mlsMessageEncoder, result.message);
      const next = this.stateOf(result.newState);
      result.consumed.forEach(zeroOutUint8Array);
      return { message, next };
    });
  }

  public receive(
    engineState: Uint8Array,
    messageBytes: Uint8Array,
    policy: EngineReceivePolicy,
  ): Promise<EngineReceiveResult> {
    return this.withClientState(engineState, async (state) => {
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
        envelope.groupId.length === state.groupContext.groupId.length &&
        envelope.groupId.every((byte, index) => byte === state.groupContext.groupId[index]);

      if (
        sameGroup &&
        envelope.contentType === contentTypes.commit &&
        envelope.epoch !== state.groupContext.epoch
      ) {
        return {
          kind: "commit",
          authenticatedData: envelope.authenticatedData.slice(),
          rejected: true,
          reason: envelope.epoch < state.groupContext.epoch ? "stale" : "future",
          removed: false,
          next: this.stateOf(state),
          content: {},
        };
      }

      const seen: SeenCommit = { removed: [] };
      const result = await processMessage({
        context: this.context(),
        state,
        message,
        callback: this.incomingPolicy(state, policy, seen),
      });
      const next = this.stateOf(result.newState);
      result.consumed.forEach(zeroOutUint8Array);

      if (result.kind === "applicationMessage") {
        if (!senderStillMember(state, envelope.epoch, result.senderLeafIndex)) {
          return {
            kind: "application",
            authenticatedData: result.aad.slice(),
            rejected: true,
            reason: "sender-removed",
            removed: false,
            next,
            content: {},
          };
        }
        return {
          kind: "application",
          content: decodeContent(result.message),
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
        assertRemovalApplied(state, result.newState, seen.sender, seen.removed);
      }
      return {
        kind:
          removed || result.newState.groupContext.epoch > state.groupContext.epoch
            ? "commit"
            : "proposal",
        authenticatedData: result.aad.slice(),
        ...(result.senderLeafIndex === undefined ? {} : { senderIndex: result.senderLeafIndex }),
        rejected: result.actionTaken === "reject",
        ...(result.actionTaken === "reject" ? { reason: "policy" as const } : {}),
        removed,
        next,
        content: {},
      };
    });
  }

  public async catchUp(
    engineState: Uint8Array,
    commits: readonly Uint8Array[],
    policy: EngineReceivePolicy,
  ): Promise<{
    readonly results: readonly EngineReceiveResult[];
    readonly next: EngineGroupState;
  }> {
    const ordered = commits.map((bytes, index) => {
      const message = decodeOrThrow(mlsMessageDecoder, bytes, "Commit MLS");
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
    ordered.sort((left, right) =>
      left.epoch < right.epoch ? -1 : left.epoch > right.epoch ? 1 : left.index - right.index,
    );

    const results: EngineReceiveResult[] = [];
    let current = engineState.slice();
    for (const commit of ordered) {
      const result = await this.receive(current, commit.bytes, policy);
      results.push(result);
      current = result.next.engineState.slice();
      if (result.removed) {
        break;
      }
    }
    const lastResult = results.at(-1);
    return {
      results,
      next: lastResult === undefined ? this.stateFromBytes(engineState) : lastResult.next,
    };
  }

  private context() {
    return { cipherSuite: this.ciphersuite, authService: this.authService };
  }

  private stateOf(state: ClientState): EngineGroupState {
    const removed = state.groupActiveState.kind === "removedFromGroup";
    return {
      engine: this.engine,
      groupId: state.groupContext.groupId.slice(),
      epoch: state.groupContext.epoch,
      kind: readKind(state),
      memberCount: getGroupMembers(state).length,
      ...(removed
        ? { removed: true, engineState: new Uint8Array(0) }
        : { engineState: encode(clientStateEncoder, state) }),
    };
  }

  private stateFromBytes(bytes: Uint8Array): EngineGroupState {
    return this.stateOf(decodeOrThrow(clientStateDecoder, bytes, "État du groupe"));
  }

  private commitOf(result: CreateCommitResult, welcome?: Uint8Array): EngineCommitResult {
    const commit = encode(mlsMessageEncoder, result.commit);
    const value = {
      commit,
      onAccept: this.stateOf(result.newState),
      onReject: this.stateOf(result.newStateOnReject),
      ...(welcome === undefined ? {} : { welcome }),
    };
    result.consumed.forEach(zeroOutUint8Array);
    result.consumedOnReject.forEach(zeroOutUint8Array);
    return value;
  }

  private incomingPolicy(
    state: ClientState,
    policy: EngineReceivePolicy,
    seen: SeenCommit,
  ): IncomingMessageCallback {
    const members = getGroupMembers(state).length;
    return (incoming) => {
      const proposals = incoming.kind === "commit" ? incoming.proposals : [incoming.proposal];
      const adds = proposals.filter(
        ({ proposal }) => proposal.proposalType === defaultProposalTypes.add,
      ).length;
      const removals = proposals.flatMap(({ proposal }) =>
        "remove" in proposal ? [Number(proposal.remove.removed)] : [],
      );

      if (policy.maxMembers !== undefined && members + adds > policy.maxMembers) {
        return "reject";
      }
      if (policy.allowRemove === false && removals.length > 0) {
        return "reject";
      }
      if (incoming.kind === "commit") {
        if (incoming.senderLeafIndex === undefined) {
          delete seen.sender;
        } else {
          seen.sender = Number(incoming.senderLeafIndex);
        }
        seen.removed = removals;
      }
      return "accept";
    };
  }

  private async withClientState<T>(
    bytes: Uint8Array,
    callback: (state: ClientState) => Promise<T>,
  ): Promise<T> {
    const copy = bytes.slice();
    try {
      return await callback(decodeOrThrow(clientStateDecoder, copy, "État du groupe"));
    } catch (cause) {
      if (cause instanceof RoomError) {
        throw cause;
      }
      throw this.engineError("L'opération ts-mls a échoué", cause);
    } finally {
      zeroOutUint8Array(copy);
    }
  }

  private engineError(message: string, cause: unknown): RoomError {
    return cause instanceof RoomError ? cause : new RoomError("ENGINE_FAILURE", message, { cause });
  }
}
