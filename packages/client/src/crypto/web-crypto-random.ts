/** Source d'aléa basée exclusivement sur `crypto.getRandomValues`. */
export class WebCryptoRandomSource {
  private readonly crypto: Crypto;

  public constructor(cryptoApi?: Crypto) {
    const runtimeCrypto =
      cryptoApi ?? (globalThis as typeof globalThis & { crypto?: Crypto }).crypto;

    if (!runtimeCrypto?.getRandomValues) {
      throw new Error("Web Crypto API indisponible dans ce runtime");
    }

    this.crypto = runtimeCrypto;
  }

  public randomBytes(length: number): Uint8Array {
    if (!Number.isSafeInteger(length) || length < 0) {
      throw new RangeError("La longueur doit être un entier positif ou nul");
    }

    const bytes = new Uint8Array(length);
    this.crypto.getRandomValues(bytes);
    return bytes;
  }
}
