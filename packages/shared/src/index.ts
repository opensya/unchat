/** Point d'entrée des types communs aux packages client et serveur. */
export type PackageBoundary = "client" | "server";

export type { LogContext, LogError, LogEvent, LogLevel, LogValue, Logger } from "./logger.js";
export { noopLogger } from "./logger.js";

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
