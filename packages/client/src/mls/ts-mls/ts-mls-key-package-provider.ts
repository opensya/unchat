import {
  DEFAULT_MLS_CIPHERSUITE,
  KeyPackageError,
  type GeneratedKeyPackage,
  type MlsKeyPackageProvider,
} from "@unchatjs/shared";
import {
  getCiphersuiteImpl,
  keyPackageDecoder,
  privateKeyPackageDecoder,
  type CiphersuiteImpl,
  type PrivateKeyPackage,
} from "ts-mls";

import {
  assertKeyPackageCiphersuite,
  assertKeyPackageConsistent,
  credentialIdentity,
  decodeOrThrow,
  generateEncodedKeyPackage,
  sameBytes,
} from "./ts-mls-utils.js";

export interface TsMlsKeyPackageProviderOptions<Credential> {
  /** Convertit la credential applicative en identité portée par la credential MLS basic. */
  readonly identityOf?: (credential: Credential) => string | Uint8Array;
}

/** Fournit des KeyPackages MLS encodés par ts-mls. */
export class TsMlsKeyPackageProvider<
  Credential = unknown,
> implements MlsKeyPackageProvider<Credential> {
  public readonly ciphersuite = DEFAULT_MLS_CIPHERSUITE;
  private readonly ciphersuitePromise: Promise<CiphersuiteImpl>;
  private readonly identityOf: (credential: Credential) => string | Uint8Array;

  public constructor(options: TsMlsKeyPackageProviderOptions<Credential> = {}) {
    this.ciphersuitePromise = getCiphersuiteImpl(DEFAULT_MLS_CIPHERSUITE);
    this.identityOf =
      options.identityOf ?? ((credential: Credential) => credentialIdentity(credential));
  }

  public async generate(input: { credential: Credential }): Promise<GeneratedKeyPackage> {
    try {
      const ciphersuite = await this.ciphersuitePromise;
      const identity = toIdentityBytes(this.identityOf(input.credential));
      return await generateEncodedKeyPackage(ciphersuite, identity);
    } catch (cause) {
      throw toKeyPackageError("La génération du KeyPackage MLS a échoué", cause);
    }
  }

  public async validate(input: {
    credential: Credential;
    publicPackage: Uint8Array;
    privatePackage: Uint8Array;
  }): Promise<void> {
    let privatePackage: PrivateKeyPackage | undefined;
    try {
      const ciphersuite = await this.ciphersuitePromise;
      const publicPackageValue = decodeOrThrow(
        keyPackageDecoder,
        input.publicPackage,
        "KeyPackage public",
      );
      privatePackage = decodeOrThrow(
        privateKeyPackageDecoder,
        input.privatePackage,
        "KeyPackage privé",
      );
      assertKeyPackageCiphersuite(publicPackageValue, ciphersuite);

      const expectedIdentity = toIdentityBytes(this.identityOf(input.credential));
      const actualCredential = publicPackageValue.leafNode.credential as {
        identity?: Uint8Array;
      };
      if (
        actualCredential.identity === undefined ||
        !sameBytes(actualCredential.identity, expectedIdentity)
      ) {
        throw new KeyPackageError(
          "INCONSISTENT_PACKAGE",
          "La credential MLS ne correspond pas à la credential applicative",
        );
      }
      await assertKeyPackageConsistent(ciphersuite, publicPackageValue, privatePackage);
    } catch (cause) {
      throw toKeyPackageError(
        "Les parties publique et privée du KeyPackage sont incohérentes",
        cause,
      );
    } finally {
      if (privatePackage !== undefined) {
        privatePackage.initPrivateKey.fill(0);
        privatePackage.hpkePrivateKey.fill(0);
        privatePackage.signaturePrivateKey.fill(0);
      }
    }
  }
}

function toIdentityBytes(value: string | Uint8Array): Uint8Array {
  if (typeof value === "string") {
    if (value.length === 0) {
      throw new KeyPackageError("INVALID_INPUT", "L'identité MLS ne peut pas être vide");
    }
    return new TextEncoder().encode(value);
  }
  if (value.length === 0) {
    throw new KeyPackageError("INVALID_INPUT", "L'identité MLS ne peut pas être vide");
  }
  return value.slice();
}

function toKeyPackageError(message: string, cause: unknown): KeyPackageError {
  if (cause instanceof KeyPackageError) {
    return cause;
  }
  return new KeyPackageError(
    cause instanceof Error && cause.message.includes("suite MLS")
      ? "UNSUPPORTED_CIPHERSUITE"
      : "INCONSISTENT_PACKAGE",
    message,
    { cause },
  );
}
