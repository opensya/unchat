export type RunnerErrorCode = "DISPOSED" | "OPERATION_FAILED";

export class RunnerError extends Error {
  constructor(
    readonly code: RunnerErrorCode,
    message: string,
    options?: { cause?: unknown },
  ) {
    super(message, options);
    this.name = "RunnerError";
  }
}

/**
 * Exécute des opérations une à la fois, dans l'ordre d'ajout.
 * run() retourne une promesse résolue avec le résultat de SA fonction.
 */
export class FunctionRunner {
  private queue: Promise<unknown> = Promise.resolve();
  private disposed = false;

  /** Ajoute une opération nommée ; l'exécution démarre dès que la file est libre. */
  run<R, A extends any[]>(
    name: string,
    func: (...args: A) => R | Promise<R>,
    ...args: A
  ): Promise<R> {
    return this.exclusive(name, async () => func(...args));
  }

  /** Résolue quand toutes les opérations déjà ajoutées sont terminées. */
  onIdle(): Promise<void> {
    return this.queue.then(() => undefined);
  }

  /** Les opérations déjà en file échouent avec DISPOSED, les nouvelles aussi. */
  dispose(): void {
    this.disposed = true;
  }

  /** File d'attente : une seule opération à la fois, erreurs normalisées. */
  private exclusive<R>(operation: string, fn: () => Promise<R>): Promise<R> {
    const run = async (): Promise<R> => {
      if (this.disposed) throw new RunnerError("DISPOSED", "Runner libéré");
      try {
        return await fn();
      } catch (cause) {
        if (cause instanceof RunnerError) throw cause;
        throw new RunnerError("OPERATION_FAILED", `${operation} a échoué`, { cause });
      }
    };
    const result = this.queue.then(run);
    this.queue = result.catch(() => undefined);
    return result;
  }
}
