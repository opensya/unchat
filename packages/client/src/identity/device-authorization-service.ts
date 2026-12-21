import {
  DEVICE_AUTHORIZATION_CONTRACT_VERSION,
  DeviceAuthorizationError,
  type BusinessIdentity,
  type DeviceAuthorizationChallenge,
  type DeviceAuthorizationCrypto,
  type DeviceAuthorizationIdentityPort,
  type DeviceAuthorizationRecord,
  type DeviceAuthorizationRequest,
  type DeviceRevocationPort,
  type DeviceRevocationTransition,
  type MlsCredential,
} from "@unchatjs/shared";

const CHALLENGE_BYTES = 32;
const DEFAULT_CHALLENGE_TTL_MS = 5 * 60 * 1000;

export interface DeviceAuthorizationServiceOptions<PublicKey> {
  readonly identity: DeviceAuthorizationIdentityPort<PublicKey>;
  readonly crypto: DeviceAuthorizationCrypto<PublicKey>;
  readonly revocation?: DeviceRevocationPort;
  readonly now?: () => number;
  readonly challengeTtlMs?: number;
}

export interface CreateChallengeInput<PublicKey> {
  readonly credential: MlsCredential<PublicKey>;
  readonly authorizerDeviceId: string;
}

/**
 * Registre local d'autorisation des appareils.
 *
 * Une autorisation exige la signature du nouvel appareil sur un défi unique et
 * la signature d'un appareil déjà autorisé. La révocation appelle d'abord le
 * port MLS de retrait avant d'invalider la clé locale.
 */
export class DeviceAuthorizationService<PublicKey = unknown> {
  private readonly records = new Map<string, DeviceAuthorizationRecord<PublicKey>>();
  private readonly challenges = new Map<string, DeviceAuthorizationChallenge>();
  private readonly inFlightChallenges = new Set<string>();
  private readonly inFlightRevocations = new Set<string>();
  private readonly now: () => number;
  private readonly challengeTtlMs: number;

  public constructor(private readonly options: DeviceAuthorizationServiceOptions<PublicKey>) {
    this.now = options.now ?? Date.now;
    this.challengeTtlMs = options.challengeTtlMs ?? DEFAULT_CHALLENGE_TTL_MS;
    if (!Number.isSafeInteger(this.challengeTtlMs) || this.challengeTtlMs <= 0) {
      throw new DeviceAuthorizationError("INVALID_INPUT", "La durée du défi est invalide");
    }
  }

  /** Autorise explicitement le premier appareil d'une identité. */
  public async registerInitial(device: {
    readonly businessIdentity: BusinessIdentity;
    readonly deviceId: string;
    readonly credential: MlsCredential<PublicKey>;
  }): Promise<DeviceAuthorizationRecord<PublicKey>> {
    const identity = await this.options.identity.validateCredential(
      device.credential,
      device.businessIdentity,
    );
    if (this.records.has(identity.deviceId)) {
      throw new DeviceAuthorizationError("ALREADY_AUTHORIZED", "L'appareil est déjà enregistré");
    }
    const record = this.createRecord(identity, this.now());
    this.records.set(record.deviceId, record);
    return record;
  }

  /** Crée un défi qui doit être signé par le nouvel appareil. */
  public async createChallenge(
    input: CreateChallengeInput<PublicKey>,
  ): Promise<DeviceAuthorizationChallenge> {
    const identity = await this.options.identity.validateCredential(input.credential);
    const authorizer = this.requireAuthorized(input.authorizerDeviceId);
    if (authorizer.businessIdentity.id !== identity.businessIdentity.id) {
      throw new DeviceAuthorizationError(
        "UNAUTHORIZED",
        "Les appareils n'appartiennent pas à la même identité",
      );
    }
    if (authorizer.deviceId === identity.deviceId) {
      throw new DeviceAuthorizationError(
        "INVALID_INPUT",
        "Un appareil ne peut pas s'autoriser lui-même",
      );
    }
    if (this.records.get(identity.deviceId)?.state === "revoked") {
      throw new DeviceAuthorizationError("ALREADY_REVOKED", "L'appareil a déjà été révoqué");
    }

    const issuedAt = this.now();
    const challenge: DeviceAuthorizationChallenge = {
      version: DEVICE_AUTHORIZATION_CONTRACT_VERSION,
      challengeId: toBase64Url(this.options.crypto.randomBytes(16)),
      businessIdentity: identity.businessIdentity,
      deviceId: identity.deviceId,
      authorizerDeviceId: authorizer.deviceId,
      nonce: this.options.crypto.randomBytes(CHALLENGE_BYTES),
      issuedAt,
      expiresAt: issuedAt + this.challengeTtlMs,
    };
    this.challenges.set(challenge.challengeId, challenge);
    return cloneChallenge(challenge);
  }

  /** Signe localement un défi et produit la demande transmissible à l'autorisateur. */
  public async signChallenge(
    challenge: DeviceAuthorizationChallenge,
    requesterDeviceId: string,
  ): Promise<DeviceAuthorizationRequest<PublicKey>> {
    assertChallengeShape(challenge);
    if (challenge.deviceId !== requesterDeviceId) {
      throw new DeviceAuthorizationError(
        "UNAUTHORIZED",
        "Le défi ne correspond pas à cet appareil",
      );
    }
    const identity = this.options.identity.get(requesterDeviceId);
    const requesterSignature = await this.options.identity.sign(
      requesterDeviceId,
      authorizationPayload(challenge, identity.credential),
    );
    return {
      challenge: cloneChallenge(challenge),
      credential: identity.credential,
      requesterSignature: requesterSignature.slice(),
    };
  }

  /** Vérifie les deux signatures et autorise l'appareil exactement une fois. */
  public async authorize(
    request: DeviceAuthorizationRequest<PublicKey>,
  ): Promise<DeviceAuthorizationRecord<PublicKey>> {
    const challenge = this.requireChallenge(request.challenge.challengeId);
    this.assertChallengeUsable(challenge);
    if (this.inFlightChallenges.has(challenge.challengeId)) {
      throw new DeviceAuthorizationError(
        "INVALID_PROOF",
        "La demande d'autorisation est déjà traitée",
      );
    }
    this.inFlightChallenges.add(challenge.challengeId);

    try {
      const requester = await this.options.identity.validateCredential(
        request.credential,
        challenge.businessIdentity,
      );
      if (requester.deviceId !== challenge.deviceId) {
        throw new DeviceAuthorizationError(
          "INVALID_PROOF",
          "La Credential ne correspond pas au défi",
        );
      }
      const payload = authorizationPayload(challenge, request.credential);
      if (
        !(await this.options.crypto.verify(
          requester.publicKey,
          payload,
          request.requesterSignature,
        ))
      ) {
        throw new DeviceAuthorizationError(
          "INVALID_PROOF",
          "La signature du nouvel appareil est invalide",
        );
      }

      const authorizer = this.requireAuthorized(challenge.authorizerDeviceId);
      const authorizerSignature = await this.options.identity.sign(authorizer.deviceId, payload);
      if (!(await this.options.crypto.verify(authorizer.publicKey, payload, authorizerSignature))) {
        throw new DeviceAuthorizationError(
          "INVALID_PROOF",
          "La signature de l'autorisateur est invalide",
        );
      }

      const existing = this.records.get(requester.deviceId);
      if (existing?.state === "authorized") {
        throw new DeviceAuthorizationError("ALREADY_AUTHORIZED", "L'appareil est déjà autorisé");
      }
      if (existing?.state === "revoked") {
        throw new DeviceAuthorizationError("ALREADY_REVOKED", "L'appareil a déjà été révoqué");
      }
      const record = this.createRecord(requester, this.now());
      this.records.set(record.deviceId, record);
      this.challenges.delete(challenge.challengeId);
      return record;
    } finally {
      this.inFlightChallenges.delete(challenge.challengeId);
    }
  }

  /** Révoque l'appareil après une transition MLS effective dans tous ses groupes. */
  public async revoke(
    deviceId: string,
    groupIds: readonly string[],
  ): Promise<readonly DeviceRevocationTransition[]> {
    const record = this.records.get(deviceId);
    if (!record) throw new DeviceAuthorizationError("NOT_FOUND", "Appareil introuvable");
    if (record.state === "revoked") {
      throw new DeviceAuthorizationError("ALREADY_REVOKED", "L'appareil est déjà révoqué");
    }
    if (!this.options.revocation) {
      throw new DeviceAuthorizationError(
        "TRANSITION_FAILED",
        "Aucun port de révocation MLS n'est configuré",
      );
    }
    if (this.inFlightRevocations.has(deviceId)) {
      throw new DeviceAuthorizationError("TRANSITION_FAILED", "La révocation est déjà en cours");
    }
    this.inFlightRevocations.add(deviceId);
    try {
      const transitions = await this.options.revocation.revokeDevice({ deviceId, groupIds });
      for (const transition of transitions) {
        if (transition.removedDeviceId !== deviceId || !groupIds.includes(transition.groupId)) {
          throw new DeviceAuthorizationError(
            "TRANSITION_FAILED",
            "La transition MLS est incohérente",
          );
        }
      }
      this.options.identity.revoke?.(deviceId);
      const revoked: DeviceAuthorizationRecord<PublicKey> = {
        ...record,
        state: "revoked",
        revokedAt: this.now(),
      };
      this.records.set(deviceId, revoked);
      return transitions;
    } catch (cause) {
      if (cause instanceof DeviceAuthorizationError) throw cause;
      throw new DeviceAuthorizationError(
        "TRANSITION_FAILED",
        "La transition MLS de révocation a échoué",
        {
          cause,
        },
      );
    } finally {
      this.inFlightRevocations.delete(deviceId);
    }
  }

  /** Refuse toute opération nécessitant un appareil autorisé. */
  public assertAuthorized(deviceId: string): DeviceAuthorizationRecord<PublicKey> {
    const record = this.records.get(deviceId);
    if (!record) throw new DeviceAuthorizationError("NOT_FOUND", "Appareil introuvable");
    if (record.state !== "authorized") {
      throw new DeviceAuthorizationError("UNAUTHORIZED", "L'appareil n'est plus autorisé");
    }
    return cloneRecord(record);
  }

  public get(deviceId: string): DeviceAuthorizationRecord<PublicKey> {
    const record = this.records.get(deviceId);
    if (!record) throw new DeviceAuthorizationError("NOT_FOUND", "Appareil introuvable");
    return cloneRecord(record);
  }

  private createRecord(
    identity: {
      readonly businessIdentity: BusinessIdentity;
      readonly deviceId: string;
      readonly publicKey: PublicKey;
      readonly credential: MlsCredential<PublicKey>;
    },
    authorizedAt: number,
  ): DeviceAuthorizationRecord<PublicKey> {
    return {
      businessIdentity: identity.businessIdentity,
      deviceId: identity.deviceId,
      publicKey: identity.publicKey,
      credential: identity.credential,
      state: "authorized",
      authorizedAt,
    };
  }

  private requireAuthorized(deviceId: string): DeviceAuthorizationRecord<PublicKey> {
    const record = this.records.get(deviceId);
    if (!record)
      throw new DeviceAuthorizationError("NOT_FOUND", "Appareil autorisateur introuvable");
    if (record.state !== "authorized") {
      throw new DeviceAuthorizationError("UNAUTHORIZED", "L'appareil autorisateur est révoqué");
    }
    return record;
  }

  private requireChallenge(challengeId: string): DeviceAuthorizationChallenge {
    const challenge = this.challenges.get(challengeId);
    if (!challenge)
      throw new DeviceAuthorizationError("NOT_FOUND", "Défi d'autorisation introuvable");
    return challenge;
  }

  private assertChallengeUsable(challenge: DeviceAuthorizationChallenge): void {
    if (challenge.expiresAt <= this.now()) {
      this.challenges.delete(challenge.challengeId);
      throw new DeviceAuthorizationError("EXPIRED", "Le défi d'autorisation est expiré");
    }
  }
}

function authorizationPayload<PublicKey>(
  challenge: DeviceAuthorizationChallenge,
  credential: MlsCredential<PublicKey>,
): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      version: challenge.version,
      challengeId: challenge.challengeId,
      businessIdentityId: challenge.businessIdentity.id,
      deviceId: challenge.deviceId,
      authorizerDeviceId: challenge.authorizerDeviceId,
      nonce: toBase64Url(challenge.nonce),
      issuedAt: challenge.issuedAt,
      expiresAt: challenge.expiresAt,
      credentialDeviceId: credential.deviceId,
      credentialIssuedAt: credential.issuedAt,
      credentialExpiresAt: credential.expiresAt,
      credentialSignature: toBase64Url(credential.signature),
    }),
  );
}

function assertChallengeShape(challenge: DeviceAuthorizationChallenge): void {
  if (
    challenge.version !== DEVICE_AUTHORIZATION_CONTRACT_VERSION ||
    !challenge.challengeId ||
    !challenge.deviceId ||
    !challenge.authorizerDeviceId ||
    !(challenge.nonce instanceof Uint8Array) ||
    challenge.nonce.length === 0
  ) {
    throw new DeviceAuthorizationError("INVALID_INPUT", "Le défi d'autorisation est mal formé");
  }
}

function cloneChallenge(challenge: DeviceAuthorizationChallenge): DeviceAuthorizationChallenge {
  return { ...challenge, nonce: challenge.nonce.slice() };
}

function cloneRecord<PublicKey>(
  record: DeviceAuthorizationRecord<PublicKey>,
): DeviceAuthorizationRecord<PublicKey> {
  return {
    ...record,
    credential: { ...record.credential, signature: record.credential.signature.slice() },
  };
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}
