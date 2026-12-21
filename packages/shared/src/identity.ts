import type { CryptoKeyPair, CryptoProvider } from "./crypto.js";

export type IdentityCredentialKind = "production" | "test";

/** Identité déclarée par l'application, distincte d'une identité cryptographique. */
export interface BusinessIdentity {
  readonly id: string;
}

/** Credential signée et attachée à un appareil précis. */
export interface MlsCredential<PublicKey = unknown> {
  readonly version: 1;
  readonly kind: IdentityCredentialKind;
  readonly businessIdentity: BusinessIdentity;
  readonly deviceId: string;
  readonly publicKey: PublicKey;
  readonly issuedAt: number;
  readonly expiresAt: number;
  readonly signature: Uint8Array;
}

/** Identité cryptographique publique d'un appareil autorisé. */
export interface DeviceIdentity<PublicKey = unknown> {
  readonly businessIdentity: BusinessIdentity;
  readonly deviceId: string;
  readonly publicKey: PublicKey;
  readonly credential: MlsCredential<PublicKey>;
}

export type IdentityErrorCode =
  | "INVALID_INPUT"
  | "INVALID_CREDENTIAL"
  | "EXPIRED_CREDENTIAL"
  | "UNAUTHORIZED"
  | "NOT_FOUND";

/** Erreur publique nettoyée : elle ne contient ni identité complète ni secret. */
export class MlsIdentityError extends Error {
  public readonly code: IdentityErrorCode;

  public constructor(code: IdentityErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "MlsIdentityError";
    this.code = code;
  }
}

/** Contrat cryptographique minimal requis par MlsIdentityStore. */
export type IdentityCryptoProvider<KeyHandle> = Pick<
  CryptoProvider<KeyHandle>,
  "randomBytes" | "generateSignatureKeyPair" | "sign" | "verify"
>;

export type IdentityKeyPair<KeyHandle> = CryptoKeyPair<KeyHandle>;
