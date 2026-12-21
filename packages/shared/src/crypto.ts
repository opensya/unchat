/** Identifiant de version du contrat de fournisseur cryptographique. */
export const CRYPTO_PROVIDER_CONTRACT_VERSION = "1" as const;

/** Suite MLS autorisée pour la première version de production. */
export const DEFAULT_MLS_CIPHERSUITE = "MLS_128_DHKEMX25519_AES128GCM_SHA256_Ed25519" as const;

export type CryptoHashAlgorithm = "SHA-256";
export type CryptoAeadAlgorithm = "AES-128-GCM" | "AES-256-GCM";
export type CryptoSignatureAlgorithm = "Ed25519";
export type CryptoKeyAgreementAlgorithm = "X25519";

export type CryptoErrorCode = "INVALID_INPUT" | "UNSUPPORTED" | "OPERATION_FAILED";

/** Erreur stable exposée par un fournisseur cryptographique. */
export class CryptoProviderError extends Error {
  public readonly code: CryptoErrorCode;

  public constructor(code: CryptoErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "CryptoProviderError";
    this.code = code;
  }
}

export interface CryptoProviderCapabilities {
  readonly hash: readonly CryptoHashAlgorithm[];
  readonly aead: readonly CryptoAeadAlgorithm[];
  readonly signature: readonly CryptoSignatureAlgorithm[];
  readonly keyAgreement: readonly CryptoKeyAgreementAlgorithm[];
}

export interface CryptoKeyPair<KeyHandle> {
  readonly publicKey: KeyHandle;
  readonly privateKey: KeyHandle;
}

export interface HkdfInput {
  readonly ikm: Uint8Array;
  readonly salt: Uint8Array;
  readonly info: Uint8Array;
  readonly length: number;
}

export interface AeadInput<KeyHandle> {
  readonly key: KeyHandle;
  readonly nonce: Uint8Array;
  readonly plaintext: Uint8Array;
  readonly authenticatedData?: Uint8Array;
}

export interface AeadDecryptInput<KeyHandle> {
  readonly key: KeyHandle;
  readonly nonce: Uint8Array;
  readonly ciphertext: Uint8Array;
  readonly authenticatedData?: Uint8Array;
}

/**
 * Contrat indépendant d'un runtime pour les primitives nécessaires à Unchat.
 *
 * Les clés sont opaques et paramétrées par `KeyHandle` : le contrat ne force
 * donc pas l'exportation d'une clé privée en octets. Un adaptateur concret est
 * responsable de respecter les garanties de son runtime et de refuser
 * explicitement une primitive non disponible.
 */
export interface CryptoProvider<KeyHandle = unknown> {
  readonly name: string;
  readonly version: string;
  readonly capabilities: CryptoProviderCapabilities;

  /** Produit des octets issus d'un générateur cryptographiquement sûr. */
  randomBytes(length: number): Uint8Array;

  /** Calcule le condensat de données sans modifier l'entrée. */
  digest(algorithm: CryptoHashAlgorithm, data: Uint8Array): Promise<Uint8Array>;

  /** Dérive un nombre exact d'octets avec HKDF. */
  hkdf(input: HkdfInput): Promise<Uint8Array>;

  /** Génère une clé opaque pour AES-GCM. */
  generateAeadKey(algorithm: CryptoAeadAlgorithm): Promise<KeyHandle>;

  /** Chiffre et authentifie une donnée ; le tag est inclus dans le résultat. */
  aeadEncrypt(algorithm: CryptoAeadAlgorithm, input: AeadInput<KeyHandle>): Promise<Uint8Array>;

  /** Authentifie puis déchiffre une donnée. */
  aeadDecrypt(
    algorithm: CryptoAeadAlgorithm,
    input: AeadDecryptInput<KeyHandle>,
  ): Promise<Uint8Array>;

  /** Génère une paire de clés de signature Ed25519. */
  generateSignatureKeyPair(): Promise<CryptoKeyPair<KeyHandle>>;

  /** Signe des données avec une clé privée opaque. */
  sign(privateKey: KeyHandle, data: Uint8Array): Promise<Uint8Array>;

  /** Vérifie une signature sans exposer d'erreur brute au consommateur. */
  verify(publicKey: KeyHandle, data: Uint8Array, signature: Uint8Array): Promise<boolean>;

  /** Génère une paire de clés d'accord X25519. */
  generateKeyAgreementKeyPair(): Promise<CryptoKeyPair<KeyHandle>>;

  /** Dérive le secret partagé X25519 sans exporter les clés privées. */
  deriveKeyAgreement(privateKey: KeyHandle, publicKey: KeyHandle): Promise<Uint8Array>;
}
