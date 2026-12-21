/** Point d'entrée public du package client E2EE. */
export const unchatClientPackage = "@unchatjs/client" as const;

export { WebCryptoRandomSource } from "./crypto/web-crypto-random.js";
export { WebCryptoProvider } from "./crypto/web-crypto-provider.js";
export { MlsIdentityStore } from "./identity/mls-identity-store.js";
export { DeviceAuthorizationService } from "./identity/device-authorization-service.js";
export { MlsKeyPackageService } from "./key-package/mls-key-package-service.js";

export {
  DIRECT_ROOM_MAX_MEMBERS,
  FakeMlsEnginePort,
  MemorySnapshotStore,
  MlsRoom,
  ROOM_SNAPSHOT_FORMAT,
  RoomError,
  TS_MLS_ENGINE_VERSION,
  TsMlsEnginePort,
  TsMlsKeyPackageProvider,
  snapshotKeyFromGroupId,
  type EngineCommitResult,
  type EngineDescriptor,
  type EngineGroupState,
  type EngineReceivePolicy,
  type EngineReceiveResult,
  type MlsEnginePort,
  type MlsRoomDependencies,
  type ReceiveRejectionReason,
  type RoomCommit,
  type RoomErrorCode,
  type RoomKind,
  type RoomLifecycleState,
  type RoomMember,
  type RoomMessageContent,
  type RoomReceiveResult,
  type TsMlsEnginePortOptions,
} from "./mls/index.js";
