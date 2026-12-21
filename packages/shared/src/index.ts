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
