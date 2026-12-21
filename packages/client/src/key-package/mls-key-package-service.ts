import {
  DEFAULT_MLS_CIPHERSUITE,
  KeyPackageError,
  SecretBuffer,
  clonePublicKeyPackage,
  type KeyPackageIdSource,
  type KeyPackageLifecycleState,
  type MlsKeyPackageProvider,
  type PublicKeyPackage,
} from "@unchatjs/shared";

const PACKAGE_ID_BYTES = 18;
const MAX_RESERVATION_ID_LENGTH = 256;

export interface MlsKeyPackageServiceOptions<Credential> {
  readonly idSource: KeyPackageIdSource;
  readonly verifyCredential: (credential: Credential) => Promise<void>;
  readonly now?: () => number;
  readonly packageTtlMs?: number;
}

export interface GenerateKeyPackageInput<Credential> {
  readonly credential: Credential;
  readonly ttlMs?: number;
}

export interface PublishedKeyPackage<Credential> extends PublicKeyPackage<Credential> {
  readonly state: KeyPackageLifecycleState;
}

interface StoredKeyPackage<Credential> {
  readonly publicPackage: PublicKeyPackage<Credential>;
  readonly privatePackage: SecretBuffer;
  state: KeyPackageLifecycleState;
  reservationId?: string;
}

/**
 * Génère, valide et consomme les KeyPackages côté client.
 *
 * Le service conserve la partie privée dans un SecretBuffer. La publication ne
 * retourne donc que la partie publique et la consommation se fait par callback,
 * sans exposer le secret au code appelant plus longtemps que nécessaire.
 */
export class MlsKeyPackageService<Credential = unknown> {
  private readonly packages = new Map<string, StoredKeyPackage<Credential>>();
  private readonly now: () => number;
  private readonly packageTtlMs: number;

  public constructor(
    private readonly provider: MlsKeyPackageProvider<Credential>,
    private readonly options: MlsKeyPackageServiceOptions<Credential>,
  ) {
    this.now = options.now ?? Date.now;
    this.packageTtlMs = options.packageTtlMs ?? 7 * 24 * 60 * 60 * 1000;

    if (!Number.isSafeInteger(this.packageTtlMs) || this.packageTtlMs <= 0) {
      throw new KeyPackageError("INVALID_INPUT", "La durée de vie du KeyPackage est invalide");
    }
    if (provider.ciphersuite !== DEFAULT_MLS_CIPHERSUITE) {
      throw new KeyPackageError("UNSUPPORTED_CIPHERSUITE", "La suite MLS n'est pas autorisée");
    }
  }

  /** Génère et vérifie un KeyPackage avant de le rendre disponible. */
  public async generate(
    input: GenerateKeyPackageInput<Credential>,
  ): Promise<PublishedKeyPackage<Credential>> {
    const ttlMs = input.ttlMs ?? this.packageTtlMs;
    if (!Number.isSafeInteger(ttlMs) || ttlMs <= 0) {
      throw new KeyPackageError("INVALID_INPUT", "La durée de vie du KeyPackage est invalide");
    }

    await this.options.verifyCredential(input.credential);
    const generated = await this.provider.generate({ credential: input.credential });
    assertBytes(generated.publicPackage, "La partie publique du KeyPackage est invalide");
    assertBytes(generated.privatePackage, "La partie privée du KeyPackage est invalide");

    try {
      await this.provider.validate({
        credential: input.credential,
        publicPackage: generated.publicPackage,
        privatePackage: generated.privatePackage,
      });
    } catch (cause) {
      generated.privatePackage.fill(0);
      throw new KeyPackageError(
        "INCONSISTENT_PACKAGE",
        "Les parties publique et privée du KeyPackage sont incohérentes",
        { cause },
      );
    }

    const createdAt = this.now();
    const packageId = toBase64Url(this.options.idSource.randomBytes(PACKAGE_ID_BYTES));
    if (this.packages.has(packageId)) {
      generated.privatePackage.fill(0);
      throw new KeyPackageError("INVALID_INPUT", "L'identifiant du KeyPackage existe déjà");
    }

    const publicPackage: PublicKeyPackage<Credential> = {
      version: 1,
      packageId,
      ciphersuite: DEFAULT_MLS_CIPHERSUITE,
      credential: input.credential,
      publicPackage: generated.publicPackage.slice(),
      createdAt,
      expiresAt: createdAt + ttlMs,
    };
    this.packages.set(packageId, {
      publicPackage,
      privatePackage: new SecretBuffer(generated.privatePackage),
      state: "available",
    });
    generated.privatePackage.fill(0);

    return this.read(packageId);
  }

  /** Retourne uniquement la partie publique destinée à la publication. */
  public publish(packageId: string): PublishedKeyPackage<Credential> {
    return this.read(packageId);
  }

  /** Vérifie à nouveau la Credential et la cohérence avant création/restauration. */
  public async validate(packageId: string): Promise<PublishedKeyPackage<Credential>> {
    const stored = this.require(packageId);
    this.refreshExpiration(stored);
    if (stored.state === "expired" || stored.state === "revoked" || stored.state === "consumed") {
      throw new KeyPackageError("INVALID_STATE", "Le KeyPackage n'est plus utilisable");
    }
    await this.options.verifyCredential(stored.publicPackage.credential);
    const privatePackage = await this.copyPrivateForValidation(stored);
    try {
      await this.provider.validate({
        credential: stored.publicPackage.credential,
        publicPackage: stored.publicPackage.publicPackage,
        privatePackage,
      });
    } catch (cause) {
      throw new KeyPackageError(
        "INCONSISTENT_PACKAGE",
        "Les parties publique et privée du KeyPackage sont incohérentes",
        { cause },
      );
    } finally {
      privatePackage.fill(0);
    }
    return this.read(packageId);
  }

  /** Réserve définitivement le package pour une opération hors ligne. */
  public reserve(packageId: string, reservationId: string): PublishedKeyPackage<Credential> {
    assertReservationId(reservationId);
    const stored = this.require(packageId);
    this.refreshExpiration(stored);
    if (stored.state === "expired")
      throw new KeyPackageError("EXPIRED", "Le KeyPackage est expiré");
    if (stored.state !== "available") {
      throw new KeyPackageError("INVALID_STATE", "Le KeyPackage n'est pas disponible");
    }
    stored.state = "reserved";
    stored.reservationId = reservationId;
    return this.read(packageId);
  }

  /** Exécute l'utilisation de la partie privée une seule fois, puis la détruit. */
  public async consume<T>(
    packageId: string,
    reservationId: string,
    operation: (privatePackage: Uint8Array) => Promise<T>,
  ): Promise<T> {
    assertReservationId(reservationId);
    const stored = this.require(packageId);
    this.refreshExpiration(stored);
    if (stored.state === "expired")
      throw new KeyPackageError("EXPIRED", "Le KeyPackage est expiré");
    if (stored.state !== "reserved") {
      throw new KeyPackageError("INVALID_STATE", "Le KeyPackage n'est pas réservé");
    }
    if (stored.reservationId !== reservationId) {
      throw new KeyPackageError(
        "RESERVATION_MISMATCH",
        "La réservation du KeyPackage est invalide",
      );
    }

    stored.state = "consumed";
    delete stored.reservationId;
    return stored.privatePackage.consumeAsync(operation);
  }

  /** Révoque un package qui ne doit plus être utilisé. */
  public revoke(packageId: string): PublishedKeyPackage<Credential> {
    const stored = this.require(packageId);
    if (stored.state === "consumed" || stored.state === "expired") {
      throw new KeyPackageError("INVALID_STATE", "Le KeyPackage ne peut plus être révoqué");
    }
    stored.state = "revoked";
    delete stored.reservationId;
    stored.privatePackage.dispose();
    return this.read(packageId);
  }

  /** Marque comme expirés les packages dont la date limite est atteinte. */
  public expire(now = this.now()): number {
    let count = 0;
    for (const stored of this.packages.values()) {
      if (
        (stored.state === "available" || stored.state === "reserved") &&
        stored.publicPackage.expiresAt <= now
      ) {
        stored.state = "expired";
        delete stored.reservationId;
        stored.privatePackage.dispose();
        count += 1;
      }
    }
    return count;
  }

  private copyPrivateForValidation(stored: StoredKeyPackage<Credential>): Uint8Array {
    try {
      return stored.privatePackage.copy();
    } catch (cause) {
      throw new KeyPackageError(
        "INVALID_STATE",
        "La partie privée du KeyPackage est indisponible",
        {
          cause,
        },
      );
    }
  }

  private read(packageId: string): PublishedKeyPackage<Credential> {
    const stored = this.require(packageId);
    this.refreshExpiration(stored);
    return { ...clonePublicKeyPackage(stored.publicPackage), state: stored.state };
  }

  private require(packageId: string): StoredKeyPackage<Credential> {
    const stored = this.packages.get(packageId);
    if (!stored) throw new KeyPackageError("NOT_FOUND", "KeyPackage introuvable");
    return stored;
  }

  private refreshExpiration(stored: StoredKeyPackage<Credential>): void {
    if (
      (stored.state === "available" || stored.state === "reserved") &&
      stored.publicPackage.expiresAt <= this.now()
    ) {
      stored.state = "expired";
      delete stored.reservationId;
      stored.privatePackage.dispose();
    }
  }
}

function assertBytes(value: Uint8Array, message: string): void {
  if (!(value instanceof Uint8Array) || value.length === 0) {
    throw new KeyPackageError("INVALID_INPUT", message);
  }
}

function assertReservationId(value: string): void {
  if (typeof value !== "string" || value.length === 0 || value.length > MAX_RESERVATION_ID_LENGTH) {
    throw new KeyPackageError("INVALID_INPUT", "L'identifiant de réservation est invalide");
  }
}

function toBase64Url(bytes: Uint8Array): string {
  if (bytes.length === 0)
    throw new KeyPackageError("INVALID_INPUT", "L'identifiant aléatoire est vide");
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
