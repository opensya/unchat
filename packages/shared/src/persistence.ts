/** Snapshot opaque d'un état cryptographique appartenant au package client. */
export interface CryptographicSnapshot {
  /** Identifie le format de l'état, pas le moteur applicatif. */
  readonly format: string;
  /** Version monotone du snapshot stocké. */
  readonly revision: number;
  /** Epoch MLS correspondante à l'état. */
  readonly epoch: bigint;
  /** Identifiant public du groupe. */
  readonly groupId: Uint8Array;
  /** État opaque du moteur MLS. */
  readonly state: Uint8Array;
}

export type SnapshotKey = string;

export type SnapshotErrorCode = "CONFLICT" | "CORRUPT" | "INTERRUPTED" | "INVALID_INPUT";

/** Erreur stable du contrat de persistance. Aucun secret ne doit y figurer. */
export class SnapshotPersistenceError extends Error {
  public readonly code: SnapshotErrorCode;

  public constructor(code: SnapshotErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "SnapshotPersistenceError";
    this.code = code;
  }
}

/**
 * Port de remplacement conditionnel d'un snapshot.
 *
 * `expectedRevision` vaut `undefined` lors d'une création. Toute mise à jour
 * doit fournir la révision lue précédemment et proposer exactement la
 * révision suivante.
 */
export interface TransactionalSnapshotStore {
  read(key: SnapshotKey): Promise<CryptographicSnapshot | undefined>;
  replace(
    key: SnapshotKey,
    expectedRevision: number | undefined,
    snapshot: CryptographicSnapshot,
  ): Promise<void>;
}

/** Persiste d'abord le nouvel état et ne rend le résultat visible qu'ensuite. */
export async function persistBeforeExpose<T>(
  store: TransactionalSnapshotStore,
  key: SnapshotKey,
  expectedRevision: number | undefined,
  snapshot: CryptographicSnapshot,
  result: T,
): Promise<T> {
  await store.replace(key, expectedRevision, snapshot);
  return result;
}

/** Copie défensive d'un snapshot avant de le transmettre à une autre couche. */
export function cloneSnapshot(snapshot: CryptographicSnapshot): CryptographicSnapshot {
  return {
    format: snapshot.format,
    revision: snapshot.revision,
    epoch: snapshot.epoch,
    groupId: snapshot.groupId.slice(),
    state: snapshot.state.slice(),
  };
}

/** Valide les invariants structurels avant toute écriture. */
export function assertValidSnapshot(snapshot: CryptographicSnapshot): void {
  if (!snapshot.format || !Number.isSafeInteger(snapshot.revision) || snapshot.revision < 1) {
    throw new SnapshotPersistenceError("INVALID_INPUT", "Le snapshot ne respecte pas son format");
  }
  if (snapshot.epoch < 0n || snapshot.groupId.length === 0 || snapshot.state.length === 0) {
    throw new SnapshotPersistenceError("INVALID_INPUT", "Le snapshot ne respecte pas son format");
  }
}
