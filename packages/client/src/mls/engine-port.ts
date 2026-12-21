import type {
  EngineDescriptor,
  ReceiveRejectionReason,
  RoomKind,
  RoomMember,
  RoomMessageContent,
} from "./room-types.js";

/** Politique appliquée lors du traitement d'un message reçu. */
export interface EngineReceivePolicy {
  readonly maxMembers?: number;
  readonly allowRemove?: boolean;
}

/** État opaque produit par le moteur après une opération. */
export interface EngineGroupState {
  readonly engine: EngineDescriptor;
  readonly groupId: Uint8Array;
  readonly epoch: bigint;
  readonly kind: RoomKind;
  readonly memberCount: number;
  readonly removed?: boolean;
  /** Octets opaques du moteur ; vides si le membre a été retiré. */
  readonly engineState: Uint8Array;
}

/**
 * Résultat d'un commit local : état si le coordinateur accepte, et état si le
 * coordinateur refuse (progression locale sans avancer l'epoch de groupe).
 */
export interface EngineCommitResult {
  readonly commit: Uint8Array;
  readonly welcome?: Uint8Array;
  readonly onAccept: EngineGroupState;
  readonly onReject: EngineGroupState;
}

export interface EngineReceiveResult {
  readonly kind: "application" | "commit" | "proposal";
  readonly content: RoomMessageContent;
  readonly authenticatedData?: Uint8Array;
  readonly senderIndex?: number;
  readonly rejected: boolean;
  readonly reason?: ReceiveRejectionReason;
  readonly removed: boolean;
  readonly next: EngineGroupState;
}

/**
 * Port interne du moteur MLS.
 *
 * Il manipule uniquement des octets et des états opaques. Il ne connaît ni le
 * stockage transactionnel, ni l'API métier MlsRoom, ni le transport.
 */
export interface MlsEnginePort {
  readonly engine: EngineDescriptor;

  createGroup(input: {
    readonly groupId: Uint8Array;
    readonly kind: RoomKind;
    readonly publicPackage: Uint8Array;
    readonly privatePackage: Uint8Array;
  }): Promise<EngineGroupState>;

  joinGroup(input: {
    readonly welcome: Uint8Array;
    readonly publicPackage: Uint8Array;
    readonly privatePackage: Uint8Array;
  }): Promise<EngineGroupState>;

  addMembers(
    engineState: Uint8Array,
    publicKeyPackages: readonly Uint8Array[],
  ): Promise<EngineCommitResult>;

  removeMember(engineState: Uint8Array, memberIndex: number): Promise<EngineCommitResult>;

  update(engineState: Uint8Array): Promise<EngineCommitResult>;

  members(engineState: Uint8Array): Promise<readonly RoomMember[]>;

  encrypt(
    engineState: Uint8Array,
    content: RoomMessageContent,
    authenticatedData?: Uint8Array,
  ): Promise<{ readonly message: Uint8Array; readonly next: EngineGroupState }>;

  receive(
    engineState: Uint8Array,
    message: Uint8Array,
    policy: EngineReceivePolicy,
  ): Promise<EngineReceiveResult>;

  /**
   * Trie et applique des commits éventuellement hors ordre. S'arrête après le
   * commit qui retire ce membre.
   */
  catchUp(
    engineState: Uint8Array,
    commits: readonly Uint8Array[],
    policy: EngineReceivePolicy,
  ): Promise<{ readonly results: readonly EngineReceiveResult[]; readonly next: EngineGroupState }>;
}
