import { DEFAULT_MLS_CIPHERSUITE } from "@unchatjs/shared";

import type {
  EngineCommitResult,
  EngineGroupState,
  EngineReceivePolicy,
  EngineReceiveResult,
  MlsEnginePort,
} from "../engine-port.js";
import { RoomError } from "../room-error.js";
import type { RoomKind, RoomMember, RoomMessageContent } from "../room-types.js";

/** Version de ts-mls ciblée par ce squelette d'adaptateur. */
export const TS_MLS_ENGINE_VERSION = "2.0.0";

export interface TsMlsEnginePortOptions {
  /**
   * Service d'authentification des credentials fourni par l'intégrateur.
   * `unsafeTestingAuthenticationService` est interdit hors tests explicites.
   */
  readonly authService: unknown;
  /** Identité locale utilisée pour les opérations de signature du moteur. */
  readonly identity: string | Uint8Array;
  readonly ciphersuite?: typeof DEFAULT_MLS_CIPHERSUITE;
}

/**
 * Squelette d'adaptateur `ts-mls` derrière MlsEnginePort.
 *
 * Les opérations de groupe seront branchées progressivement. Cette classe fixe
 * la frontière et refuse explicitement les appels non encore implémentés.
 */
export class TsMlsEnginePort implements MlsEnginePort {
  public readonly engine = {
    name: "ts-mls",
    version: TS_MLS_ENGINE_VERSION,
  } as const;

  private readonly identity: Uint8Array;
  private readonly ciphersuite: typeof DEFAULT_MLS_CIPHERSUITE;

  private constructor(
    private readonly authService: unknown,
    identity: Uint8Array,
    ciphersuite: typeof DEFAULT_MLS_CIPHERSUITE,
  ) {
    this.identity = identity;
    this.ciphersuite = ciphersuite;
  }

  public static async create(options: TsMlsEnginePortOptions): Promise<TsMlsEnginePort> {
    if (options.authService == null) {
      throw new RoomError("INVALID_INPUT", "Un AuthenticationService est obligatoire");
    }
    if (
      options.ciphersuite !== undefined &&
      options.ciphersuite !== DEFAULT_MLS_CIPHERSUITE
    ) {
      throw new RoomError("INVALID_INPUT", "La suite MLS demandée n'est pas autorisée");
    }

    const identity =
      typeof options.identity === "string"
        ? new TextEncoder().encode(options.identity)
        : options.identity.slice();

    // La dépendance ts-mls est déclarée ; l'initialisation complète du contexte
    // (getCiphersuiteImpl, etc.) sera branchée dans une itération suivante.
    return new TsMlsEnginePort(
      options.authService,
      identity,
      options.ciphersuite ?? DEFAULT_MLS_CIPHERSUITE,
    );
  }

  public get localIdentity(): Uint8Array {
    return this.identity.slice();
  }

  public get suite(): typeof DEFAULT_MLS_CIPHERSUITE {
    return this.ciphersuite;
  }

  public createGroup(_input: {
    readonly groupId: Uint8Array;
    readonly kind: RoomKind;
    readonly publicPackage: Uint8Array;
    readonly privatePackage: Uint8Array;
  }): Promise<EngineGroupState> {
    return Promise.reject(notImplemented("createGroup"));
  }

  public joinGroup(_input: {
    readonly welcome: Uint8Array;
    readonly publicPackage: Uint8Array;
    readonly privatePackage: Uint8Array;
  }): Promise<EngineGroupState> {
    return Promise.reject(notImplemented("joinGroup"));
  }

  public addMembers(
    _engineState: Uint8Array,
    _publicKeyPackages: readonly Uint8Array[],
  ): Promise<EngineCommitResult> {
    return Promise.reject(notImplemented("addMembers"));
  }

  public removeMember(
    _engineState: Uint8Array,
    _memberIndex: number,
  ): Promise<EngineCommitResult> {
    return Promise.reject(notImplemented("removeMember"));
  }

  public update(_engineState: Uint8Array): Promise<EngineCommitResult> {
    return Promise.reject(notImplemented("update"));
  }

  public members(_engineState: Uint8Array): Promise<readonly RoomMember[]> {
    return Promise.reject(notImplemented("members"));
  }

  public encrypt(
    _engineState: Uint8Array,
    _content: RoomMessageContent,
    _authenticatedData?: Uint8Array,
  ): Promise<{ readonly message: Uint8Array; readonly next: EngineGroupState }> {
    return Promise.reject(notImplemented("encrypt"));
  }

  public receive(
    _engineState: Uint8Array,
    _message: Uint8Array,
    _policy: EngineReceivePolicy,
  ): Promise<EngineReceiveResult> {
    return Promise.reject(notImplemented("receive"));
  }

  public catchUp(
    _engineState: Uint8Array,
    _commits: readonly Uint8Array[],
    _policy: EngineReceivePolicy,
  ): Promise<{ readonly results: readonly EngineReceiveResult[]; readonly next: EngineGroupState }> {
    return Promise.reject(notImplemented("catchUp"));
  }
}

function notImplemented(operation: string): RoomError {
  return new RoomError(
    "ENGINE_FAILURE",
    `L'adaptateur ts-mls n'implémente pas encore ${operation}`,
  );
}
