import {
  decode,
  defaultCapabilities,
  type CiphersuiteImpl,
  type Decoder,
  type KeyPackage,
  type PrivateKeyPackage,
  type ClientState,
  type AuthenticationService,
  defaultCredentialTypes,
  encode,
  generateKeyPackage,
  keyPackageEncoder,
  privateKeyPackageEncoder,
  zeroOutUint8Array,
  leafNodeSources,
  nodeTypes,
} from "ts-mls";

import { RoomError } from "../room-error.js";
import type { RoomKind } from "../room-types.js";

/** Extension privée qui transporte la nature métier de la room. */
export const KIND_EXTENSION = 0xf001;

/** Décode une valeur ts-mls et transforme les erreurs internes en erreur stable du client. */
export function decodeOrThrow<T>(decoder: Decoder<T>, bytes: Uint8Array, label: string): T {
  try {
    const value = decode(decoder, bytes.slice());
    if (!value) {
      throw new Error("Le décodeur n'a produit aucune valeur");
    }
    return value;
  } catch (cause) {
    throw new RoomError("INVALID_INPUT", `${label} illisible`, { cause });
  }
}

/** Construit le contexte MLS après vérification minimale du service d'authentification. */
export function assertAuthenticationService(
  value: unknown,
): asserts value is AuthenticationService {
  if (
    value === null ||
    typeof value !== "object" ||
    typeof (value as AuthenticationService).validateCredentialBatch !== "function" ||
    !Number.isSafeInteger((value as AuthenticationService).batchSize) ||
    (value as AuthenticationService).batchSize <= 0
  ) {
    throw new RoomError("INVALID_INPUT", "Un AuthenticationService valide est obligatoire");
  }
}

/** Vérifie qu'un KeyPackage utilise la suite configurée par l'adaptateur. */
export function assertKeyPackageCiphersuite(
  publicPackage: KeyPackage,
  ciphersuite: CiphersuiteImpl,
): void {
  if (publicPackage.cipherSuite !== ciphersuite.id) {
    throw new RoomError("INVALID_INPUT", "Le KeyPackage utilise une suite MLS non autorisée");
  }
}

/**
 * Vérifie les deux correspondances critiques d'un KeyPackage local : signature
 * de feuille et clé privée HPKE d'initialisation.
 */
export async function assertKeyPackageConsistent(
  ciphersuite: CiphersuiteImpl,
  publicPackage: KeyPackage,
  privatePackage: PrivateKeyPackage,
): Promise<void> {
  const mismatch = () =>
    new RoomError("INVALID_INPUT", "Les clés privées ne correspondent pas au KeyPackage public");
  const probe = new TextEncoder().encode("unchat-keypackage-consistency");

  try {
    const signature = await ciphersuite.signature.sign(
      privatePackage.signaturePrivateKey.slice(),
      probe,
    );
    const validSignature = await ciphersuite.signature.verify(
      publicPackage.leafNode.signaturePublicKey,
      probe,
      signature,
    );
    if (!validSignature) {
      throw mismatch();
    }

    const sealed = await ciphersuite.hpke.seal(
      await ciphersuite.hpke.importPublicKey(publicPackage.leafNode.hpkePublicKey),
      probe,
      probe,
    );
    const opened = await ciphersuite.hpke.open(
      await ciphersuite.hpke.importPrivateKey(privatePackage.hpkePrivateKey.slice()),
      sealed.enc,
      sealed.ct,
      probe,
    );
    if (opened.length !== probe.length || opened.some((byte, index) => byte !== probe[index])) {
      throw mismatch();
    }
  } catch (cause) {
    if (cause instanceof RoomError) {
      throw cause;
    }
    throw new RoomError(
      "INVALID_INPUT",
      "Les clés privées ne correspondent pas au KeyPackage public",
      { cause },
    );
  }
}

/** Efface les clés privées décodées dès que l'opération qui les utilise est terminée. */
export function clearPrivateKeyPackage(privatePackage: PrivateKeyPackage): void {
  zeroOutUint8Array(privatePackage.initPrivateKey);
  zeroOutUint8Array(privatePackage.hpkePrivateKey);
  zeroOutUint8Array(privatePackage.signaturePrivateKey);
}

/** Capacités par défaut auxquelles on ajoute l'extension métier de room. */
export function roomCapabilities() {
  const capabilities = defaultCapabilities();
  return {
    ...capabilities,
    extensions: [...new Set([...capabilities.extensions, KIND_EXTENSION])],
  };
}

/** Génère les octets d'identité du credential MLS basic. */
export function credentialIdentity(value: unknown): Uint8Array {
  if (typeof value === "string") {
    return new TextEncoder().encode(value);
  }
  if (value instanceof Uint8Array) {
    return value.slice();
  }
  if (typeof value === "object" && value !== null) {
    const candidate = value as { deviceId?: unknown; identity?: unknown };
    if (typeof candidate.deviceId === "string") {
      return new TextEncoder().encode(candidate.deviceId);
    }
    if (typeof candidate.identity === "string") {
      return new TextEncoder().encode(candidate.identity);
    }
  }
  throw new RoomError("INVALID_INPUT", "Le credential doit fournir une identité MLS textuelle");
}

/** Génère un KeyPackage ts-mls en utilisant le credential basic de MLS. */
export async function generateEncodedKeyPackage(
  ciphersuite: CiphersuiteImpl,
  identity: Uint8Array,
): Promise<{ publicPackage: Uint8Array; privatePackage: Uint8Array }> {
  if (identity.length === 0) {
    throw new RoomError("INVALID_INPUT", "L'identité MLS ne peut pas être vide");
  }

  const generated = await generateKeyPackage({
    credential: {
      credentialType: defaultCredentialTypes.basic,
      identity,
    },
    cipherSuite: ciphersuite,
    capabilities: roomCapabilities(),
  });

  try {
    return {
      publicPackage: encode(keyPackageEncoder, generated.publicPackage),
      privatePackage: encode(privateKeyPackageEncoder, generated.privatePackage),
    };
  } finally {
    clearPrivateKeyPackage(generated.privatePackage);
  }
}

/** Récupère la nature de room inscrite dans le GroupContext. */
export function readKind(state: ClientState): RoomKind {
  const extension = state.groupContext.extensions.find(
    (candidate) => candidate.extensionType === KIND_EXTENSION,
  );

  if (extension && extension.extensionData instanceof Uint8Array) {
    try {
      const value = JSON.parse(new TextDecoder().decode(extension.extensionData)) as {
        kind?: unknown;
      };
      if (value.kind === "direct" || value.kind === "group") {
        return value.kind;
      }
    } catch {
      // Une extension illisible est traitée comme une room de groupe.
    }
  }

  return "group";
}

/** Retourne la feuille d'un membre, ou undefined lorsque l'indice est vacant. */
export function leafAt(state: ClientState, leafIndex: number) {
  const node = state.ratchetTree[leafIndex * 2];
  return node?.nodeType === nodeTypes.leaf ? node.leaf : undefined;
}

/** Compare deux tableaux sans convertir les clés en chaînes. */
export function sameBytes(left: Uint8Array, right: Uint8Array): boolean {
  return left.length === right.length && left.every((byte, index) => byte === right[index]);
}

/** Vérifie qu'un message tardif provient toujours du même membre MLS. */
export function senderStillMember(
  state: ClientState,
  messageEpoch: bigint,
  senderIndex: number,
): boolean {
  if (messageEpoch >= state.groupContext.epoch) {
    return true;
  }

  const historicalTree = state.historicalReceiverData.get(messageEpoch)?.ratchetTree;
  const historicalLeaf = historicalTree?.[senderIndex * 2];
  const then = historicalLeaf?.nodeType === nodeTypes.leaf ? historicalLeaf.leaf : undefined;
  const now = leafAt(state, senderIndex);
  return (
    then !== undefined &&
    now !== undefined &&
    sameBytes(then.signaturePublicKey, now.signaturePublicKey)
  );
}

/** Vérifie les invariants MLS imposés à un retrait. */
export function assertRemovalApplied(
  before: ClientState,
  after: ClientState,
  senderIndex: number,
  removed: readonly number[],
): void {
  const fail = (reason: string) =>
    new RoomError("ENGINE_FAILURE", `Retrait non conforme : ${reason}`);

  if (after.groupContext.epoch !== before.groupContext.epoch + 1n) {
    throw fail("l'epoch n'a pas avancé");
  }
  for (const index of removed) {
    if (leafAt(after, index)) {
      throw fail(`le membre ${index} est toujours dans l'arbre`);
    }
  }

  const previous = leafAt(before, senderIndex);
  const current = leafAt(after, senderIndex);
  if (
    previous === undefined ||
    current === undefined ||
    current.leafNodeSource !== leafNodeSources.commit ||
    sameBytes(previous.hpkePublicKey, current.hpkePublicKey)
  ) {
    throw fail("pas d'UpdatePath : les clés de l'émetteur n'ont pas été renouvelées");
  }
}

/** Vérifie qu'un retrait local vise un membre existant autre que soi-même. */
export function assertRemovable(state: ClientState, memberIndex: number): void {
  if (!Number.isInteger(memberIndex) || memberIndex < 0) {
    throw new RoomError("INVALID_INPUT", "memberIndex doit être un entier positif ou nul");
  }
  if (memberIndex === Number(state.privatePath.leafIndex)) {
    throw new RoomError("INVALID_INPUT", "Un membre ne peut pas se retirer lui-même");
  }
  if (!leafAt(state, memberIndex)) {
    throw new RoomError("INVALID_INPUT", `Aucun membre à l'indice ${memberIndex}`);
  }
}

/** Encode un contenu applicatif strictement limité au contrat de room actuel. */
export function encodeContent(content: { text?: string }): Uint8Array {
  if (content === null || typeof content !== "object" || Array.isArray(content)) {
    throw new RoomError("INVALID_INPUT", "Le contenu du message doit être un objet");
  }
  if (content.text !== undefined && typeof content.text !== "string") {
    throw new RoomError("INVALID_INPUT", "Le champ « text » doit être une chaîne");
  }
  return new TextEncoder().encode(JSON.stringify(content));
}

/** Décode et valide le contenu applicatif d'un message MLS. */
export function decodeContent(bytes: Uint8Array): { text?: string } {
  let value: unknown;
  try {
    value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch (cause) {
    throw new RoomError("INVALID_INPUT", "Contenu du message illisible", { cause });
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new RoomError("INVALID_INPUT", "Le contenu du message doit être un objet");
  }
  const text = (value as { text?: unknown }).text;
  if (text !== undefined && typeof text !== "string") {
    throw new RoomError("INVALID_INPUT", "Le champ « text » doit être une chaîne");
  }
  return text === undefined ? {} : { text };
}
