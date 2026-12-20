import {
  decode,
  defaultCapabilities,
  defaultCredentialTypes,
  encode,
  generateKeyPackage,
  getCiphersuiteImpl,
  keyPackageEncoder,
  privateKeyPackageEncoder,
  zeroOutUint8Array,
  type AuthenticationService,
  type CiphersuiteImpl,
  type CiphersuiteName,
  type ClientState,
  type Decoder,
  type KeyPackage,
  type MlsContext,
  type PrivateKeyPackage,
} from "ts-mls";
import {
  DEFAULT_MLS_CIPHERSUITE,
  MlsImpl,
  type MlsImplOptions,
  type MlsKeyPackage,
} from "../mls-engine-impl.js";
import { RoomError, type RoomKind } from "../mls-engine-adapter.js";

/** Version de ts-mls ciblée par cet adaptateur (informative, voir `engineVersion`). */
export const TS_MLS_ENGINE_VERSION = "2.0.0";

/** Type d'extension personnalisé (plage applicative) qui porte la nature du groupe. */
export const KIND_EXTENSION = 0xf001;

export interface TsMlsImplOptions {
  readonly cipherSuite?: CiphersuiteName | CiphersuiteImpl;
  /**
   * Service d'authentification des credentials. Volontairement obligatoire :
   * `unsafeTestingAuthenticationService` ne convient qu'aux tests.
   */
  readonly authService: AuthenticationService;
}

// ===========================================================================
// Utilitaires
// ===========================================================================

export function decodeOrThrow<T>(decoder: Decoder<T>, bytes: Uint8Array, what: string): T {
  let value: T | undefined;
  try {
    // Selon l'entrée, `decode` renvoie undefined ou lève une CodecError.
    value = decode(decoder, bytes.slice());
  } catch (cause) {
    throw new RoomError("INVALID_INPUT", `${what} illisible`, { cause });
  }
  if (!value) throw new RoomError("INVALID_INPUT", `${what} illisible`);
  return value;
}

/**
 * Vérifie que les clés privées correspondent au KeyPackage public (signature + HPKE de la feuille).
 * Sans cela, un groupe est créé mais inutilisable : les autres membres rejettent ses signatures.
 */
export async function assertKeyPackageConsistent(
  impl: CiphersuiteImpl,
  publicPackage: KeyPackage,
  privatePackage: PrivateKeyPackage,
): Promise<void> {
  const mismatch = () =>
    new RoomError("INVALID_INPUT", "Les clés privées ne correspondent pas au KeyPackage public");
  const probe = new TextEncoder().encode("keypackage-consistency");

  try {
    const signature = await impl.signature.sign(privatePackage.signaturePrivateKey.slice(), probe);
    const signed = await impl.signature.verify(
      publicPackage.leafNode.signaturePublicKey,
      probe,
      signature,
    );
    if (!signed) throw mismatch();

    const { ct, enc } = await impl.hpke.seal(
      await impl.hpke.importPublicKey(publicPackage.leafNode.hpkePublicKey),
      probe,
      probe,
    );
    const opened = await impl.hpke.open(
      await impl.hpke.importPrivateKey(privatePackage.hpkePrivateKey.slice()),
      enc,
      ct,
      probe,
    );
    if (opened.length !== probe.length || opened.some((b, i) => b !== probe[i])) throw mismatch();
  } catch (cause) {
    if (cause instanceof RoomError) throw cause;
    throw new RoomError(
      "INVALID_INPUT",
      "Les clés privées ne correspondent pas au KeyPackage public",
      {
        cause,
      },
    );
  }
}

export function clearPrivateKeyPackage(privatePackage: PrivateKeyPackage): void {
  zeroOutUint8Array(privatePackage.initPrivateKey);
  zeroOutUint8Array(privatePackage.hpkePrivateKey);
  zeroOutUint8Array(privatePackage.signaturePrivateKey);
}

export function readKind(state: ClientState): RoomKind {
  const extension = state.groupContext.extensions.find((e) => e.extensionType === KIND_EXTENSION);

  // Les extensions standard portent un objet ; seule une extension
  // personnalisée porte des octets.
  if (extension && extension.extensionData instanceof Uint8Array) {
    try {
      const { kind } = JSON.parse(new TextDecoder().decode(extension.extensionData));
      if (kind === "direct" || kind === "group") return kind;
    } catch {
      /* extension illisible : traitée comme un groupe ordinaire */
    }
  }

  return "group";
}

/** Capabilities par défaut + KIND_EXTENSION, sans quoi l'extension serait refusée dans le GroupContext. */
function roomCapabilities() {
  const base = defaultCapabilities();
  return { ...base, extensions: [...new Set([...base.extensions, KIND_EXTENSION])] };
}

export class TsMlsImpl extends MlsImpl<CiphersuiteImpl, AuthenticationService> {
  constructor(options: {
    impl: CiphersuiteImpl;
    authService: AuthenticationService;
    identity: Uint8Array;
  }) {
    super(options.impl, options.authService, options.identity);
  }

  static async create({
    cipherSuite = DEFAULT_MLS_CIPHERSUITE,
    authService,
    identity,
  }: Omit<MlsImplOptions, "cipherSuite"> & TsMlsImplOptions) {
    const impl =
      typeof cipherSuite === "string" ? await getCiphersuiteImpl(cipherSuite) : cipherSuite;

    const id = typeof identity === "string" ? new TextEncoder().encode(identity) : identity.slice();

    return new TsMlsImpl({ impl, authService, identity: id });
  }

  public override async generateKeyPackage(): Promise<MlsKeyPackage> {
    const { publicPackage, privatePackage } = await generateKeyPackage({
      credential: {
        credentialType: defaultCredentialTypes.basic,
        identity: this.identity,
      },
      cipherSuite: this.impl,
      capabilities: roomCapabilities(),
    });

    try {
      return {
        publicPackage: encode(keyPackageEncoder, publicPackage),
        privatePackage: encode(privateKeyPackageEncoder, privatePackage),
      };
    } finally {
      clearPrivateKeyPackage(privatePackage);
    }
  }

  // =========================================================================
  // Interne
  // =========================================================================

  context(): MlsContext {
    return { cipherSuite: this.impl, authService: this.authService };
  }
}
