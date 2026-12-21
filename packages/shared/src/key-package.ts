import { DEFAULT_MLS_CIPHERSUITE } from "./crypto.js";

export const KEY_PACKAGE_CONTRACT_VERSION = 1 as const;

/** États applicatifs d'un KeyPackage local. */
export type KeyPackageLifecycleState =
  | "available"
  | "reserved"
  | "consumed"
  | "expired"
  | "revoked";

export type KeyPackageErrorCode =
  | "INVALID_INPUT"
  | "UNSUPPORTED_CIPHERSUITE"
  | "INCONSISTENT_PACKAGE"
  | "INVALID_STATE"
  | "NOT_FOUND"
  | "EXPIRED"
  | "RESERVATION_MISMATCH";

/** Erreur publique du cycle de vie des KeyPackages. */
export class KeyPackageError extends Error {
  public readonly code: KeyPackageErrorCode;

  public constructor(code: KeyPackageErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "KeyPackageError";
    this.code = code;
  }
}

/** Partie publiable d'un KeyPackage ; elle ne contient aucun secret privé. */
export interface PublicKeyPackage<Credential = unknown> {
  readonly version: typeof KEY_PACKAGE_CONTRACT_VERSION;
  readonly packageId: string;
  readonly ciphersuite: typeof DEFAULT_MLS_CIPHERSUITE;
  readonly credential: Credential;
  readonly publicPackage: Uint8Array;
  readonly createdAt: number;
  readonly expiresAt: number;
}

/** Partie conservée localement par le client et jamais envoyée au serveur. */
export interface GeneratedKeyPackage {
  readonly publicPackage: Uint8Array;
  readonly privatePackage: Uint8Array;
}

/** Résultat d'une génération par un adaptateur de moteur MLS. */
export interface MlsKeyPackageProvider<Credential = unknown> {
  readonly ciphersuite: typeof DEFAULT_MLS_CIPHERSUITE;

  generate(input: { credential: Credential }): Promise<GeneratedKeyPackage>;

  /** Vérifie notamment que la signature et la clé HPKE privées correspondent au public. */
  validate(input: {
    credential: Credential;
    publicPackage: Uint8Array;
    privatePackage: Uint8Array;
  }): Promise<void>;
}

/** Source d'identifiants aléatoires indépendante du runtime. */
export interface KeyPackageIdSource {
  randomBytes(length: number): Uint8Array;
}

/** Copie défensive d'une partie publique avant publication ou transmission. */
export function clonePublicKeyPackage<Credential>(
  packageValue: PublicKeyPackage<Credential>,
): PublicKeyPackage<Credential> {
  return {
    ...packageValue,
    credential: packageValue.credential,
    publicPackage: packageValue.publicPackage.slice(),
  };
}
