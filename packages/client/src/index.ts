/** Point d'entrée public du package client E2EE. */
export const unchatClientPackage = "@unchatjs/client" as const;

export { WebCryptoRandomSource } from "./crypto/web-crypto-random.js";
export { WebCryptoProvider } from "./crypto/web-crypto-provider.js";
