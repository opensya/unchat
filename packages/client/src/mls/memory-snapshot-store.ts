import {
  SnapshotPersistenceError,
  assertValidSnapshot,
  cloneSnapshot,
  type CryptographicSnapshot,
  type SnapshotKey,
  type TransactionalSnapshotStore,
} from "@unchatjs/shared";

/**
 * Store transactionnel en mémoire destiné aux tests et aux démonstrations.
 * Il n'offre aucune durabilité et ne doit pas être utilisé en production.
 */
export class MemorySnapshotStore implements TransactionalSnapshotStore {
  private readonly snapshots = new Map<SnapshotKey, CryptographicSnapshot>();

  public async read(key: SnapshotKey): Promise<CryptographicSnapshot | undefined> {
    const snapshot = this.snapshots.get(key);
    return snapshot ? cloneSnapshot(snapshot) : undefined;
  }

  public async replace(
    key: SnapshotKey,
    expectedRevision: number | undefined,
    snapshot: CryptographicSnapshot,
  ): Promise<void> {
    assertValidSnapshot(snapshot);

    const current = this.snapshots.get(key);
    if (expectedRevision === undefined) {
      if (current) {
        throw new SnapshotPersistenceError("CONFLICT", "Un snapshot existe déjà pour cette clé");
      }
      if (snapshot.revision !== 1) {
        throw new SnapshotPersistenceError(
          "INVALID_INPUT",
          "La première révision d'un snapshot doit valoir 1",
        );
      }
    } else {
      if (!current) {
        throw new SnapshotPersistenceError(
          "CONFLICT",
          "Snapshot introuvable pour la révision attendue",
        );
      }
      if (current.revision !== expectedRevision) {
        throw new SnapshotPersistenceError("CONFLICT", "Révision de snapshot concurrente");
      }
      if (snapshot.revision !== expectedRevision + 1) {
        throw new SnapshotPersistenceError(
          "INVALID_INPUT",
          "La révision proposée doit être la suivante",
        );
      }
    }

    this.snapshots.set(key, cloneSnapshot(snapshot));
  }
}
