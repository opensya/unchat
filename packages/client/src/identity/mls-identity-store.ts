import {
  MlsIdentityError,
  type BusinessIdentity,
  type DeviceIdentity,
  type IdentityCryptoProvider,
  type MlsCredential,
} from "@unchatjs/shared";

const DEFAULT_CREDENTIAL_TTL_MS = 365 * 24 * 60 * 60 * 1000;
const MAX_BUSINESS_IDENTITY_LENGTH = 256;
const DEVICE_ID_BYTES = 16;
const encoder = new TextEncoder();

interface StoredIdentity<KeyHandle> {
  readonly device: DeviceIdentity<KeyHandle>;
  privateKey: KeyHandle | undefined;
}

export interface CreateIdentityInput {
  readonly businessIdentity: BusinessIdentity;
  readonly deviceId?: string;
}

export interface MlsIdentityStoreOptions {
  readonly now?: () => number;
  readonly credentialTtlMs?: number;
}

/**
 * Store local des identités cryptographiques par appareil.
 *
 * La clé privée reste dans le store et n'est accessible que par l'opération de
 * signature. L'association métier est une déclaration à vérifier par la
 * politique d'authentification de l'application ; elle n'est pas déduite d'un
 * simple identifiant fourni par l'appelant.
 */
export class MlsIdentityStore<KeyHandle> {
  private readonly identities = new Map<string, StoredIdentity<KeyHandle>>();
  private readonly now: () => number;
  private readonly credentialTtlMs: number;

  public constructor(
    private readonly crypto: IdentityCryptoProvider<KeyHandle>,
    options: MlsIdentityStoreOptions = {},
  ) {
    this.now = options.now ?? Date.now;
    this.credentialTtlMs = options.credentialTtlMs ?? DEFAULT_CREDENTIAL_TTL_MS;

    if (!Number.isSafeInteger(this.credentialTtlMs) || this.credentialTtlMs <= 0) {
      throw new MlsIdentityError("INVALID_INPUT", "La durée de Credential est invalide");
    }
  }

  /** Crée et autorise localement la première identité d'un appareil. */
  public async create(input: CreateIdentityInput): Promise<DeviceIdentity<KeyHandle>> {
    const businessIdentity = normalizeBusinessIdentity(input.businessIdentity);
    const deviceId = input.deviceId ?? toBase64Url(this.crypto.randomBytes(DEVICE_ID_BYTES));

    validateDeviceId(deviceId);

    if (this.identities.has(deviceId)) {
      throw new MlsIdentityError("INVALID_INPUT", "L'appareil existe déjà");
    }

    const pair = await this.crypto.generateSignatureKeyPair();
    const issuedAt = this.now();
    const credentialWithoutSignature = {
      version: 1 as const,
      kind: "production" as const,
      businessIdentity,
      deviceId,
      publicKey: pair.publicKey,
      issuedAt,
      expiresAt: issuedAt + this.credentialTtlMs,
    };
    const signature = await this.crypto.sign(
      pair.privateKey,
      credentialPayload(credentialWithoutSignature),
    );
    const credential: MlsCredential<KeyHandle> = { ...credentialWithoutSignature, signature };
    const device: DeviceIdentity<KeyHandle> = {
      businessIdentity,
      deviceId,
      publicKey: pair.publicKey,
      credential,
    };

    this.identities.set(deviceId, { device, privateKey: pair.privateKey });

    return device;
  }

  /** Retourne une copie de la référence publique locale. */
  public get(deviceId: string): DeviceIdentity<KeyHandle> {
    const stored = this.identities.get(deviceId);
    if (!stored) throw new MlsIdentityError("NOT_FOUND", "Identité d'appareil introuvable");

    return stored.device;
  }

  /** Signe sans exposer la clé privée au consommateur du store. */
  public async sign(deviceId: string, data: Uint8Array): Promise<Uint8Array> {
    const stored = this.identities.get(deviceId);
    if (!stored) throw new MlsIdentityError("NOT_FOUND", "Identité d'appareil introuvable");
    if (stored.privateKey === undefined) {
      throw new MlsIdentityError("UNAUTHORIZED", "L'appareil a été révoqué localement");
    }

    await this.validateCredential(stored.device.credential);

    return this.crypto.sign(stored.privateKey, data);
  }

  /** Invalide la clé privée locale après une révocation MLS effective. */
  public revoke(deviceId: string): void {
    const stored = this.identities.get(deviceId);
    if (!stored) throw new MlsIdentityError("NOT_FOUND", "Identité d'appareil introuvable");
    stored.privateKey = undefined;
  }

  /** Vérifie une Credential avant toute utilisation par le moteur MLS. */
  public async validateCredential(
    credential: MlsCredential<KeyHandle>,
    expectedBusinessIdentity?: BusinessIdentity,
  ): Promise<DeviceIdentity<KeyHandle>> {
    validateCredentialShape(credential);
    const now = this.now();

    if (credential.kind !== "production") {
      throw new MlsIdentityError("INVALID_CREDENTIAL", "La Credential n'est pas de production");
    }
    if (credential.expiresAt <= now || credential.issuedAt > now) {
      throw new MlsIdentityError(
        "EXPIRED_CREDENTIAL",
        "La Credential n'est pas valide dans le temps",
      );
    }
    if (
      expectedBusinessIdentity &&
      normalizeBusinessIdentity(expectedBusinessIdentity).id !== credential.businessIdentity.id
    ) {
      throw new MlsIdentityError(
        "UNAUTHORIZED",
        "La Credential ne correspond pas à l'identité attendue",
      );
    }

    const valid = await this.crypto.verify(
      credential.publicKey,
      credentialPayload(credential),
      credential.signature,
    );
    if (!valid) {
      throw new MlsIdentityError(
        "INVALID_CREDENTIAL",
        "La signature de la Credential est invalide",
      );
    }

    return {
      businessIdentity: credential.businessIdentity,
      deviceId: credential.deviceId,
      publicKey: credential.publicKey,
      credential,
    };
  }

  /** Autorise une Credential vérifiée dans le registre local des appareils. */
  public async authorize(
    credential: MlsCredential<KeyHandle>,
    expectedBusinessIdentity: BusinessIdentity,
  ): Promise<DeviceIdentity<KeyHandle>> {
    const device = await this.validateCredential(credential, expectedBusinessIdentity);
    const local = this.identities.get(device.deviceId);
    if (local?.privateKey === undefined) {
      throw new MlsIdentityError("UNAUTHORIZED", "L'appareil a été révoqué localement");
    }
    if (local && local.device.publicKey !== device.publicKey) {
      throw new MlsIdentityError(
        "INVALID_CREDENTIAL",
        "La clé publique de l'appareil est incohérente",
      );
    }
    return device;
  }
}

function normalizeBusinessIdentity(identity: BusinessIdentity): BusinessIdentity {
  if (
    typeof identity.id !== "string" ||
    identity.id.length === 0 ||
    identity.id.length > MAX_BUSINESS_IDENTITY_LENGTH ||
    containsControlCharacter(identity.id)
  ) {
    throw new MlsIdentityError("INVALID_INPUT", "L'identité métier est invalide");
  }
  return { id: identity.id };
}

function validateDeviceId(deviceId: string): void {
  if (!deviceId || deviceId.length > 128 || containsControlCharacter(deviceId)) {
    throw new MlsIdentityError("INVALID_INPUT", "L'identifiant d'appareil est invalide");
  }
}

function containsControlCharacter(value: string): boolean {
  for (const character of value) {
    const codePoint = character.codePointAt(0) ?? 0;
    if (codePoint <= 0x1f || codePoint === 0x7f) return true;
  }

  return false;
}

function validateCredentialShape<KeyHandle>(credential: MlsCredential<KeyHandle>): void {
  if (
    credential.version !== 1 ||
    typeof credential.deviceId !== "string" ||
    typeof credential.issuedAt !== "number" ||
    typeof credential.expiresAt !== "number" ||
    !(credential.signature instanceof Uint8Array)
  ) {
    throw new MlsIdentityError("INVALID_CREDENTIAL", "La Credential est mal formée");
  }

  validateDeviceId(credential.deviceId);
  normalizeBusinessIdentity(credential.businessIdentity);
}

function credentialPayload<KeyHandle>(
  credential: Omit<MlsCredential<KeyHandle>, "signature"> | MlsCredential<KeyHandle>,
): Uint8Array {
  return encoder.encode(
    JSON.stringify({
      version: credential.version,
      kind: credential.kind,
      businessIdentity: credential.businessIdentity.id,
      deviceId: credential.deviceId,
      issuedAt: credential.issuedAt,
      expiresAt: credential.expiresAt,
    }),
  );
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);

  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
