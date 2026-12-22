import { RoomError } from "./room-error.js";

/**
 * File d'exécution sérialisée : une seule opération MlsRoom à la fois.
 * Empêche les courses entre send, receive, commit et persistance.
 */
export class OperationQueue {
  private chain: Promise<unknown> = Promise.resolve();
  private disposed = false;

  public run<T>(operation: string, fn: () => Promise<T>): Promise<T> {
    if (this.disposed) {
      return Promise.reject(new RoomError("DISPOSED", "La room est fermée"));
    }

    const run = this.chain.then(() => {
      if (this.disposed) {
        throw new RoomError("DISPOSED", "La room est fermée");
      }
      return fn();
    });

    this.chain = run.then(
      () => undefined,
      () => undefined,
    );

    return run.catch((cause: unknown) => {
      if (cause instanceof RoomError) throw cause;
      throw new RoomError("ENGINE_FAILURE", `Échec de l'opération ${operation}`, { cause });
    });
  }

  public dispose(): void {
    this.disposed = true;
  }
}
