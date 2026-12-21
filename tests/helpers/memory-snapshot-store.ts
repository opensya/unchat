import {
  assertValidSnapshot,
  cloneSnapshot,
  SnapshotPersistenceError,
  type CryptographicSnapshot,
  type SnapshotKey,
  type TransactionalSnapshotStore,
} from "../../packages/shared/src/persistence.js";

interface MemoryEntry {
  snapshot: CryptographicSnapshot;
  checksum: string;
}

/**
 * Adaptateur mémoire destiné aux tests du port transactionnel.
 *
 * Il ne constitue pas un stockage de production : son contenu disparaît avec
 * le processus et son checksum ne remplace pas une authentification durable.
 */
export class MemorySnapshotStore implements TransactionalSnapshotStore {
  private readonly entries = new Map<SnapshotKey, MemoryEntry>();

  public constructor(private readonly beforeCommit?: () => void) {}

  public async read(key: SnapshotKey): Promise<CryptographicSnapshot | undefined> {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.assertIntegrity(entry);
    return cloneSnapshot(entry.snapshot);
  }

  public async replace(
    key: SnapshotKey,
    expectedRevision: number | undefined,
    snapshot: CryptographicSnapshot,
  ): Promise<void> {
    assertValidSnapshot(snapshot);
    const current = this.entries.get(key);
    if (current) this.assertIntegrity(current);

    const currentRevision = current?.snapshot.revision;
    if (currentRevision !== expectedRevision) {
      throw new SnapshotPersistenceError("CONFLICT", "La révision du snapshot est obsolète");
    }
    if (snapshot.revision !== (currentRevision ?? 0) + 1) {
      throw new SnapshotPersistenceError(
        "CONFLICT",
        "La nouvelle révision du snapshot est invalide",
      );
    }

    try {
      this.beforeCommit?.();
    } catch (cause) {
      throw new SnapshotPersistenceError(
        "INTERRUPTED",
        "La persistance du snapshot a été interrompue",
        {
          cause,
        },
      );
    }

    const copy = cloneSnapshot(snapshot);
    this.entries.set(key, { snapshot: copy, checksum: checksum(copy) });
  }

  /** Corrompt volontairement l'entrée pour tester la détection d'intégrité. */
  public corruptForTest(key: SnapshotKey): void {
    const entry = this.entries.get(key);
    if (!entry) throw new Error("Snapshot absent");
    entry.snapshot.state[0] = (entry.snapshot.state[0] ?? 0) ^ 0xff;
  }

  private assertIntegrity(entry: MemoryEntry): void {
    if (checksum(entry.snapshot) !== entry.checksum) {
      throw new SnapshotPersistenceError("CORRUPT", "Le snapshot est corrompu");
    }
  }
}

function checksum(snapshot: CryptographicSnapshot): string {
  let value = 2166136261;
  const update = (byte: number) => {
    value ^= byte;
    value = Math.imul(value, 16777619) >>> 0;
  };

  for (const byte of new TextEncoder().encode(snapshot.format)) update(byte);
  for (const byte of new TextEncoder().encode(snapshot.revision.toString())) update(byte);
  for (const byte of new TextEncoder().encode(snapshot.epoch.toString())) update(byte);
  for (const byte of snapshot.groupId) update(byte);
  for (const byte of snapshot.state) update(byte);

  return value.toString(16);
}
