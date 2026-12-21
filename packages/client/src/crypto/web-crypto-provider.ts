import {
  CryptoProviderError,
  type AeadDecryptInput,
  type AeadInput,
  type CryptoAeadAlgorithm,
  type CryptoHashAlgorithm,
  type CryptoKeyPair as PortableCryptoKeyPair,
  type CryptoProvider,
  type CryptoProviderCapabilities,
  type HkdfInput,
} from "@unchatjs/shared";

const AES_GCM_TAG_LENGTH = 128;
const AES_GCM_NONCE_LENGTH = 12;
const SHA256_OUTPUT_LENGTH = 32;
const HKDF_SHA256_MAX_LENGTH = 255 * SHA256_OUTPUT_LENGTH;

const capabilities: CryptoProviderCapabilities = {
  hash: ["SHA-256"],
  aead: ["AES-128-GCM", "AES-256-GCM"],
  // Ed25519 et X25519 restent dépendants du runtime ; ils ne sont donc pas
  // déclarés comme capacités garanties par cet adaptateur.
  signature: [],
  keyAgreement: [],
};

type WebCryptoKeyPair = PortableCryptoKeyPair<CryptoKey>;

function copy(bytes: Uint8Array): Uint8Array<ArrayBuffer> {
  const result = new Uint8Array(new ArrayBuffer(bytes.byteLength));
  result.set(bytes);
  return result;
}

function assertLength(length: number, name: string): void {
  if (!Number.isInteger(length) || length < 0) {
    throw new CryptoProviderError("INVALID_INPUT", `${name} doit être un entier positif ou nul`);
  }
}

function assertAeadNonce(nonce: Uint8Array): void {
  if (nonce.length !== AES_GCM_NONCE_LENGTH) {
    throw new CryptoProviderError(
      "INVALID_INPUT",
      `Le nonce AES-GCM doit contenir ${AES_GCM_NONCE_LENGTH} octets`,
    );
  }
}

function toBytes(buffer: ArrayBuffer): Uint8Array<ArrayBuffer> {
  return new Uint8Array(buffer);
}

function operationError(operation: string, cause: unknown): CryptoProviderError {
  if (cause instanceof CryptoProviderError) return cause;
  return new CryptoProviderError(
    "OPERATION_FAILED",
    `Échec de l'opération cryptographique : ${operation}`,
    {
      cause,
    },
  );
}

function unsupportedError(operation: string, cause: unknown): CryptoProviderError {
  return new CryptoProviderError(
    "UNSUPPORTED",
    `Primitive non disponible dans ce runtime : ${operation}`,
    {
      cause,
    },
  );
}

/**
 * Adaptateur des primitives standardisées du Web Crypto API.
 *
 * L'adaptateur ne fournit aucune implémentation de secours. Les runtimes qui
 * ne supportent pas Ed25519 ou X25519 échouent explicitement et doivent être
 * classés « à valider » dans la matrice de compatibilité.
 */
export class WebCryptoProvider implements CryptoProvider<CryptoKey> {
  public readonly name = "web-crypto";
  public readonly version = "1";
  public readonly capabilities = capabilities;

  private readonly crypto: Crypto;

  public constructor(cryptoApi?: Crypto) {
    const runtimeCrypto =
      cryptoApi ?? (globalThis as typeof globalThis & { crypto?: Crypto }).crypto;

    if (!runtimeCrypto?.subtle || !runtimeCrypto.getRandomValues) {
      throw new CryptoProviderError("UNSUPPORTED", "Web Crypto API indisponible dans ce runtime");
    }

    this.crypto = runtimeCrypto;
  }

  public randomBytes(length: number): Uint8Array {
    assertLength(length, "La longueur");
    const bytes = new Uint8Array(length);
    this.crypto.getRandomValues(bytes);
    return bytes;
  }

  public async digest(algorithm: CryptoHashAlgorithm, data: Uint8Array): Promise<Uint8Array> {
    if (algorithm !== "SHA-256") {
      throw new CryptoProviderError("UNSUPPORTED", `Condensat non autorisé : ${algorithm}`);
    }

    try {
      return toBytes(await this.crypto.subtle.digest(algorithm, copy(data)));
    } catch (cause) {
      throw operationError("digest", cause);
    }
  }

  public async hkdf(input: HkdfInput): Promise<Uint8Array> {
    assertLength(input.length, "La longueur HKDF");
    if (input.length > HKDF_SHA256_MAX_LENGTH) {
      throw new CryptoProviderError("INVALID_INPUT", "La longueur HKDF dépasse la limite SHA-256");
    }

    try {
      const key = await this.crypto.subtle.importKey("raw", copy(input.ikm), "HKDF", false, [
        "deriveBits",
      ]);
      const derived = await this.crypto.subtle.deriveBits(
        {
          name: "HKDF",
          hash: "SHA-256",
          salt: copy(input.salt),
          info: copy(input.info),
        },
        key,
        input.length * 8,
      );
      return toBytes(derived);
    } catch (cause) {
      throw operationError("hkdf", cause);
    }
  }

  public async generateAeadKey(algorithm: CryptoAeadAlgorithm): Promise<CryptoKey> {
    const length =
      algorithm === "AES-128-GCM" ? 128 : algorithm === "AES-256-GCM" ? 256 : undefined;
    if (!length) {
      throw new CryptoProviderError("UNSUPPORTED", `Chiffrement AEAD non autorisé : ${algorithm}`);
    }

    try {
      const key = await this.crypto.subtle.generateKey({ name: "AES-GCM", length }, false, [
        "encrypt",
        "decrypt",
      ]);
      return key as CryptoKey;
    } catch (cause) {
      throw operationError("generateAeadKey", cause);
    }
  }

  public async aeadEncrypt(
    algorithm: CryptoAeadAlgorithm,
    input: AeadInput<CryptoKey>,
  ): Promise<Uint8Array> {
    assertAeadNonce(input.nonce);
    const params: AesGcmParams = {
      name: "AES-GCM",
      iv: copy(input.nonce),
      tagLength: AES_GCM_TAG_LENGTH,
    };
    if (input.authenticatedData) params.additionalData = copy(input.authenticatedData);

    if (algorithm !== "AES-128-GCM" && algorithm !== "AES-256-GCM") {
      throw new CryptoProviderError("UNSUPPORTED", `Chiffrement AEAD non autorisé : ${algorithm}`);
    }

    try {
      return toBytes(await this.crypto.subtle.encrypt(params, input.key, copy(input.plaintext)));
    } catch (cause) {
      throw operationError("aeadEncrypt", cause);
    }
  }

  public async aeadDecrypt(
    algorithm: CryptoAeadAlgorithm,
    input: AeadDecryptInput<CryptoKey>,
  ): Promise<Uint8Array> {
    assertAeadNonce(input.nonce);
    const params: AesGcmParams = {
      name: "AES-GCM",
      iv: copy(input.nonce),
      tagLength: AES_GCM_TAG_LENGTH,
    };
    if (input.authenticatedData) params.additionalData = copy(input.authenticatedData);

    if (algorithm !== "AES-128-GCM" && algorithm !== "AES-256-GCM") {
      throw new CryptoProviderError("UNSUPPORTED", `Chiffrement AEAD non autorisé : ${algorithm}`);
    }

    try {
      return toBytes(await this.crypto.subtle.decrypt(params, input.key, copy(input.ciphertext)));
    } catch (cause) {
      throw operationError("aeadDecrypt", cause);
    }
  }

  public async generateSignatureKeyPair(): Promise<WebCryptoKeyPair> {
    try {
      const pair = await this.crypto.subtle.generateKey(
        { name: "Ed25519" } as AlgorithmIdentifier,
        true,
        ["sign", "verify"],
      );
      return pair as globalThis.CryptoKeyPair;
    } catch (cause) {
      throw unsupportedError("Ed25519", cause);
    }
  }

  public async sign(privateKey: CryptoKey, data: Uint8Array): Promise<Uint8Array> {
    try {
      return toBytes(
        await this.crypto.subtle.sign(
          { name: "Ed25519" } as AlgorithmIdentifier,
          privateKey,
          copy(data),
        ),
      );
    } catch (cause) {
      throw unsupportedError("Ed25519", cause);
    }
  }

  public async verify(
    publicKey: CryptoKey,
    data: Uint8Array,
    signature: Uint8Array,
  ): Promise<boolean> {
    try {
      return await this.crypto.subtle.verify(
        { name: "Ed25519" } as AlgorithmIdentifier,
        publicKey,
        copy(signature),
        copy(data),
      );
    } catch (cause) {
      throw unsupportedError("Ed25519", cause);
    }
  }

  public async generateKeyAgreementKeyPair(): Promise<WebCryptoKeyPair> {
    try {
      const pair = await this.crypto.subtle.generateKey(
        { name: "X25519" } as AlgorithmIdentifier,
        true,
        ["deriveBits"],
      );
      return pair as globalThis.CryptoKeyPair;
    } catch (cause) {
      throw unsupportedError("X25519", cause);
    }
  }

  public async deriveKeyAgreement(
    privateKey: CryptoKey,
    publicKey: CryptoKey,
  ): Promise<Uint8Array> {
    try {
      const secret = await this.crypto.subtle.deriveBits(
        { name: "X25519", public: publicKey } as AlgorithmIdentifier,
        privateKey,
        256,
      );
      return toBytes(secret);
    } catch (cause) {
      throw unsupportedError("X25519", cause);
    }
  }
}
