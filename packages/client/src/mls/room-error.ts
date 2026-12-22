/** Codes d'erreur stables de l'API métier MlsRoom. */
export type RoomErrorCode =
  | "NOT_READY"
  | "ALREADY_READY"
  | "COMMIT_PENDING"
  | "NO_PENDING_COMMIT"
  | "INVALID_INPUT"
  | "POLICY_VIOLATION"
  | "SNAPSHOT_MISMATCH"
  | "REMOVED"
  | "DISPOSED"
  | "ENGINE_FAILURE";

/** Erreur publique de MlsRoom. Ne doit contenir aucun secret. */
export class RoomError extends Error {
  public readonly code: RoomErrorCode;

  public constructor(code: RoomErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RoomError";
    this.code = code;
  }
}
