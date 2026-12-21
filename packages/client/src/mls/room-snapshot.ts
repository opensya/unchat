import {
  assertValidSnapshot,
  cloneSnapshot,
  type CryptographicSnapshot,
} from "@unchatjs/shared";

import { RoomError } from "./room-error.js";
import type { EngineDescriptor, RoomKind } from "./room-types.js";
import type { EngineGroupState } from "./engine-port.js";

export const ROOM_SNAPSHOT_FORMAT = "unchat.mls-room.v1" as const;

interface RoomSnapshotEnvelopeV1 {
  readonly v: 1;
  readonly engine: EngineDescriptor;
  readonly kind: RoomKind;
  readonly memberCount: number;
  readonly removed?: boolean;
  readonly engineState: Uint8Array;
}

/** Identifiant de stockage dérivé du groupId. */
export function snapshotKeyFromGroupId(groupId: Uint8Array): string {
  let binary = "";
  for (const byte of groupId) binary += String.fromCharCode(byte);
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

export function encodeRoomSnapshot(
  group: EngineGroupState,
  revision: number,
): CryptographicSnapshot {
  const envelope: RoomSnapshotEnvelopeV1 = {
    v: 1,
    engine: group.engine,
    kind: group.kind,
    memberCount: group.memberCount,
    ...(group.removed ? { removed: true } : {}),
    engineState: group.engineState.slice(),
  };

  const state = encodeEnvelope(envelope);
  const snapshot: CryptographicSnapshot = {
    format: ROOM_SNAPSHOT_FORMAT,
    revision,
    epoch: group.epoch,
    groupId: group.groupId.slice(),
    state,
  };
  assertValidSnapshot(snapshot);
  return snapshot;
}

export function decodeRoomSnapshot(snapshot: CryptographicSnapshot): {
  readonly meta: {
    readonly engine: EngineDescriptor;
    readonly kind: RoomKind;
    readonly memberCount: number;
    readonly removed: boolean;
    readonly epoch: bigint;
    readonly groupId: Uint8Array;
    readonly revision: number;
  };
  readonly engineState: Uint8Array;
} {
  if (snapshot.format !== ROOM_SNAPSHOT_FORMAT) {
    throw new RoomError("SNAPSHOT_MISMATCH", "Format de snapshot incompatible");
  }

  const envelope = decodeEnvelope(snapshot.state);
  return {
    meta: {
      engine: envelope.engine,
      kind: envelope.kind,
      memberCount: envelope.memberCount,
      removed: envelope.removed === true,
      epoch: snapshot.epoch,
      groupId: snapshot.groupId.slice(),
      revision: snapshot.revision,
    },
    engineState: envelope.engineState.slice(),
  };
}

export function toEngineGroupState(
  snapshot: CryptographicSnapshot,
): EngineGroupState {
  const decoded = decodeRoomSnapshot(snapshot);
  return {
    engine: decoded.meta.engine,
    groupId: decoded.meta.groupId,
    epoch: decoded.meta.epoch,
    kind: decoded.meta.kind,
    memberCount: decoded.meta.memberCount,
    ...(decoded.meta.removed ? { removed: true } : {}),
    engineState: decoded.engineState,
  };
}

export function cloneRoomSnapshot(snapshot: CryptographicSnapshot): CryptographicSnapshot {
  return cloneSnapshot(snapshot);
}

function encodeEnvelope(envelope: RoomSnapshotEnvelopeV1): Uint8Array {
  const header = new TextEncoder().encode(
    JSON.stringify({
      v: envelope.v,
      engine: envelope.engine,
      kind: envelope.kind,
      memberCount: envelope.memberCount,
      removed: envelope.removed === true,
      engineStateLength: envelope.engineState.length,
    }),
  );

  const out = new Uint8Array(4 + header.length + envelope.engineState.length);
  const view = new DataView(out.buffer);
  view.setUint32(0, header.length, false);
  out.set(header, 4);
  out.set(envelope.engineState, 4 + header.length);
  return out;
}

function decodeEnvelope(bytes: Uint8Array): RoomSnapshotEnvelopeV1 {
  if (bytes.length < 4) {
    throw new RoomError("SNAPSHOT_MISMATCH", "Snapshot illisible");
  }

  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const headerLength = view.getUint32(0, false);
  if (headerLength <= 0 || 4 + headerLength > bytes.length) {
    throw new RoomError("SNAPSHOT_MISMATCH", "Snapshot illisible");
  }

  let header: {
    v?: unknown;
    engine?: { name?: unknown; version?: unknown };
    kind?: unknown;
    memberCount?: unknown;
    removed?: unknown;
    engineStateLength?: unknown;
  };

  try {
    header = JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(bytes.subarray(4, 4 + headerLength)),
    ) as typeof header;
  } catch (cause) {
    throw new RoomError("SNAPSHOT_MISMATCH", "Snapshot illisible", { cause });
  }

  if (
    header.v !== 1 ||
    typeof header.engine?.name !== "string" ||
    typeof header.engine.version !== "string" ||
    (header.kind !== "direct" && header.kind !== "group") ||
    typeof header.memberCount !== "number" ||
    !Number.isSafeInteger(header.memberCount) ||
    header.memberCount < 0 ||
    typeof header.engineStateLength !== "number" ||
    header.engineStateLength !== bytes.length - 4 - headerLength
  ) {
    throw new RoomError("SNAPSHOT_MISMATCH", "Snapshot illisible");
  }

  return {
    v: 1,
    engine: { name: header.engine.name, version: header.engine.version },
    kind: header.kind,
    memberCount: header.memberCount,
    ...(header.removed === true ? { removed: true } : {}),
    engineState: bytes.subarray(4 + headerLength).slice(),
  };
}
