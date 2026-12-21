/** Nature d'une conversation. Un « direct » est limité à deux membres. */
export type RoomKind = "direct" | "group";

export const DIRECT_ROOM_MAX_MEMBERS = 2;

/** Contenu applicatif transporté dans un message MLS. */
export interface RoomMessageContent {
  readonly text?: string;
}

/** Métadonnées publiques d'un moteur MLS encapsulé. */
export interface EngineDescriptor {
  readonly name: string;
  readonly version: string;
}

/** Membre visible d'un groupe. */
export interface RoomMember {
  readonly index: number;
  readonly identity: Uint8Array;
}

/** Commit produit localement et en attente de coordination. */
export interface RoomCommit {
  readonly commit: Uint8Array;
  readonly welcome?: Uint8Array;
}

/**
 * Pourquoi un message n'a pas été appliqué :
 * - `stale` : commit d'une epoch passée ;
 * - `future` : commit d'une epoch à venir ;
 * - `policy` : refusé par la politique de la room ;
 * - `sender-removed` : message d'un membre retiré depuis.
 */
export type ReceiveRejectionReason = "stale" | "future" | "policy" | "sender-removed";

export interface RoomReceiveResult {
  readonly kind: "application" | "commit" | "proposal";
  readonly content: RoomMessageContent;
  readonly authenticatedData?: Uint8Array;
  readonly senderIndex?: number;
  readonly rejected: boolean;
  readonly reason?: ReceiveRejectionReason;
  /** Vrai si ce message est le commit qui retire ce membre du groupe. */
  readonly removed: boolean;
}

export type RoomLifecycleState = "empty" | "ready" | "commit-pending" | "removed" | "disposed";
