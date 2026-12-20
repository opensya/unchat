// ===========================================================================
// Types standardisés
// ===========================================================================
export const MLS_PROTOCOL_VERSION = "1.0" as const;

export const DEFAULT_MLS_CIPHERSUITE = "MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519" as const;

/** KeyPackage sous forme binaire (à usage unique). La partie privée ne doit jamais être publiée. */
export interface MlsKeyPackage {
  readonly publicPackage: Uint8Array;
  readonly privatePackage: Uint8Array;
}

// ===========================================================================
// Erreurs
// ===========================================================================

export type MlsImplErrorCode =
  | "NOT_READY"
  | "ALREADY_READY"
  | "INVALID_INPUT"
  | "POLICY_VIOLATION"
  | "ENGINE_FAILURE";

/** Seule erreur que la room laisse sortir ; l'erreur d'origine est dans `cause`. */
export class MlsImplError extends Error {
  public readonly code: MlsImplErrorCode;

  public constructor(code: MlsImplErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RoomError";
    this.code = code;
  }
}

export interface MlsImplOptions {
  readonly cipherSuite?: unknown;
  readonly authService: unknown;
  readonly identity: string | Uint8Array;
}

export abstract class MlsImpl<Impl = unknown, AuthService = unknown> {
  constructor(
    public readonly impl: Impl,
    public readonly authService: AuthService,
    public readonly identity: Uint8Array,
  ) {}

  /** Room vide : appelez ensuite `createGroup` ou `joinGroup`. */
  static async create(_optins: MlsImplOptions): Promise<MlsImpl> {
    throw new MlsImplError("ENGINE_FAILURE", "Method not implemented! Use derived class");
  }

  /**
   * Génère un KeyPackage binaire pour une identité (credential "basic").
   * Chaque appel crée une nouvelle paire de clés de signature.
   */
  public abstract generateKeyPackage(): Promise<MlsKeyPackage>;
}
