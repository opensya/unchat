/** Point d'entrée public du package client E2EE. */
export const unchatClientPackage = "@unchatjs/client" as const;

export { WebCryptoRandomSource } from "./crypto/web-crypto-random.js";
export { WebCryptoProvider } from "./crypto/web-crypto-provider.js";
export { MlsIdentityStore } from "./identity/mls-identity-store.js";
export {
  MlsIdentityKeyPackageService,
  type MlsIdentityKeyPackageServiceOptions,
} from "./identity/mls-identity-key-package-service.js";
export { DeviceAuthorizationService } from "./identity/device-authorization-service.js";
export { MlsKeyPackageService } from "./key-package/mls-key-package-service.js";

export * from "./mls/index.js";
