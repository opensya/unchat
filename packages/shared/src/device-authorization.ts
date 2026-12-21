import type { BusinessIdentity, DeviceIdentity, MlsCredential } from "./identity.js";

export const DEVICE_AUTHORIZATION_CONTRACT_VERSION = 1 as const;

export type DeviceAuthorizationState = "authorized" | "revoked";

export type DeviceAuthorizationErrorCode =
  | "INVALID_INPUT"
  | "INVALID_PROOF"
  | "NOT_FOUND"
  | "UNAUTHORIZED"
  | "EXPIRED"
  | "ALREADY_AUTHORIZED"
  | "ALREADY_REVOKED"
  | "TRANSITION_FAILED";

/** Erreur publique du registre local des appareils. */
export class DeviceAuthorizationError extends Error {
  public readonly code: DeviceAuthorizationErrorCode;

  public constructor(
    code: DeviceAuthorizationErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "DeviceAuthorizationError";
    this.code = code;
  }
}

/** Défi à signer par l'appareil qui demande son autorisation. */
export interface DeviceAuthorizationChallenge {
  readonly version: typeof DEVICE_AUTHORIZATION_CONTRACT_VERSION;
  readonly challengeId: string;
  readonly businessIdentity: BusinessIdentity;
  readonly deviceId: string;
  readonly authorizerDeviceId: string;
  readonly nonce: Uint8Array;
  readonly issuedAt: number;
  readonly expiresAt: number;
}

/** Demande signée par le nouvel appareil, avant approbation d'un appareil autorisé. */
export interface DeviceAuthorizationRequest<PublicKey = unknown> {
  readonly challenge: DeviceAuthorizationChallenge;
  readonly credential: MlsCredential<PublicKey>;
  readonly requesterSignature: Uint8Array;
}

/** Référence publique conservée pour chaque appareil autorisé ou révoqué. */
export interface DeviceAuthorizationRecord<PublicKey = unknown> {
  readonly businessIdentity: BusinessIdentity;
  readonly deviceId: string;
  readonly publicKey: PublicKey;
  readonly credential: MlsCredential<PublicKey>;
  readonly state: DeviceAuthorizationState;
  readonly authorizedAt: number;
  readonly revokedAt?: number;
}

/** Transition MLS produite pour retirer un appareil de chaque groupe concerné. */
export interface DeviceRevocationTransition {
  readonly groupId: string;
  readonly epoch: bigint;
  readonly commit: Uint8Array;
  readonly removedDeviceId: string;
}

/** Port vers l'adaptateur MLS : la révocation administrative seule est interdite. */
export interface DeviceRevocationPort {
  revokeDevice(input: {
    readonly deviceId: string;
    readonly groupIds: readonly string[];
  }): Promise<readonly DeviceRevocationTransition[]>;
}

/** Interface minimale utilisée par le service d'autorisation. */
export interface DeviceAuthorizationIdentityPort<PublicKey = unknown> {
  get(deviceId: string): DeviceIdentity<PublicKey>;
  sign(deviceId: string, data: Uint8Array): Promise<Uint8Array>;
  validateCredential(
    credential: MlsCredential<PublicKey>,
    expectedBusinessIdentity?: BusinessIdentity,
  ): Promise<DeviceIdentity<PublicKey>>;
  revoke?(deviceId: string): void;
}

/** Primitives nécessaires à la vérification des signatures d'autorisation. */
export interface DeviceAuthorizationCrypto<PublicKey> {
  randomBytes(length: number): Uint8Array;
  verify(publicKey: PublicKey, data: Uint8Array, signature: Uint8Array): Promise<boolean>;
}
