/** Point d'entrée des types communs aux packages client et serveur. */
export type PackageBoundary = "client" | "server";

export type { LogContext, LogError, LogEvent, LogLevel, LogValue, Logger } from "./logger.js";
export { noopLogger } from "./logger.js";
export {
  bestEffortSecretMaterial,
  SecretBuffer,
  wipeBytes,
  type SecretMaterialPort,
  type SecureRandomPort,
} from "./secure-material.js";
export {
  assertValidSnapshot,
  cloneSnapshot,
  persistBeforeExpose,
  SnapshotPersistenceError,
  type CryptographicSnapshot,
  type SnapshotErrorCode,
  type SnapshotKey,
  type TransactionalSnapshotStore,
} from "./persistence.js";
export {
  MlsIdentityError,
  type BusinessIdentity,
  type DeviceIdentity,
  type IdentityCredentialKind,
  type IdentityCryptoProvider,
  type IdentityErrorCode,
  type IdentityKeyPair,
  type MlsCredential,
} from "./identity.js";
export {
  DEVICE_AUTHORIZATION_CONTRACT_VERSION,
  DeviceAuthorizationError,
  type DeviceAuthorizationChallenge,
  type DeviceAuthorizationCrypto,
  type DeviceAuthorizationErrorCode,
  type DeviceAuthorizationIdentityPort,
  type DeviceAuthorizationRecord,
  type DeviceAuthorizationRequest,
  type DeviceAuthorizationState,
  type DeviceRevocationPort,
  type DeviceRevocationTransition,
} from "./device-authorization.js";

export {
  CRYPTO_PROVIDER_CONTRACT_VERSION,
  DEFAULT_MLS_CIPHERSUITE,
  CryptoProviderError,
} from "./crypto.js";
export type {
  AeadDecryptInput,
  AeadInput,
  CryptoAeadAlgorithm,
  CryptoErrorCode,
  CryptoHashAlgorithm,
  CryptoKeyAgreementAlgorithm,
  CryptoKeyPair,
  CryptoProvider,
  CryptoProviderCapabilities,
  CryptoSignatureAlgorithm,
  HkdfInput,
} from "./crypto.js";
export {
  KEY_PACKAGE_CONTRACT_VERSION,
  KeyPackageError,
  clonePublicKeyPackage,
  type GeneratedKeyPackage,
  type KeyPackageErrorCode,
  type KeyPackageIdSource,
  type KeyPackageLifecycleState,
  type MlsKeyPackageProvider,
  type PublicKeyPackage,
} from "./key-package.js";
