import {
  persistBeforeExpose,
  type SecretMaterialPort,
  type TransactionalSnapshotStore,
  bestEffortSecretMaterial,
} from "@unchatjs/shared";

import type {
  MlsEnginePort,
  EngineCommitResult,
  EngineGroupState,
  EngineReceivePolicy,
} from "./engine-port.js";
import type { MlsKeyPackageService } from "../key-package/mls-key-package-service.js";
import { OperationQueue } from "./operation-queue.js";
import { RoomError } from "./room-error.js";
import {
  decodeRoomSnapshot,
  encodeRoomSnapshot,
  snapshotKeyFromGroupId,
  toEngineGroupState,
} from "./room-snapshot.js";
import {
  DIRECT_ROOM_MAX_MEMBERS,
  type RoomCommit,
  type RoomKind,
  type RoomLifecycleState,
  type RoomMember,
  type RoomMessageContent,
  type RoomReceiveResult,
} from "./room-types.js";

export interface MlsRoomDependencies {
  readonly engine: MlsEnginePort;
  readonly store: TransactionalSnapshotStore;
  readonly secrets?: SecretMaterialPort;
  /** Source d'identifiant de groupe lorsque aucun groupId n'est fourni. */
  readonly randomBytes?: (length: number) => Uint8Array;
}

interface RoomMeta {
  readonly groupId: Uint8Array;
  readonly epoch: bigint;
  readonly kind: RoomKind;
  readonly memberCount: number;
  readonly removed: boolean;
  readonly revision: number;
  readonly snapshotKey: string;
}

interface PendingCommit {
  readonly onAccept: EngineGroupState;
  readonly onReject: EngineGroupState;
}

/**
 * API métier d'une conversation MLS.
 *
 * MlsRoom orchestre le moteur, la persistance transactionnelle et les
 * politiques de room. Elle n'expose aucun type interne du moteur MLS.
 */
export class MlsRoom {
  private readonly queue: OperationQueue = new OperationQueue();
  private readonly secrets: SecretMaterialPort;
  private readonly randomBytes: (length: number) => Uint8Array;
  private meta: RoomMeta | undefined;
  private pending: PendingCommit | undefined;
  private disposed = false;

  private constructor(private readonly deps: MlsRoomDependencies) {
    this.secrets = deps.secrets ?? bestEffortSecretMaterial;
    this.randomBytes =
      deps.randomBytes ??
      ((length: number) => {
        if (typeof globalThis.crypto?.getRandomValues !== "function") {
          throw new RoomError("ENGINE_FAILURE", "Aucune source d'aléa sécurisée disponible");
        }
        const bytes = new Uint8Array(length);
        globalThis.crypto.getRandomValues(bytes);
        return bytes;
      });
  }

  /** Room vide prête pour createGroup ou joinGroup. */
  public static open(deps: MlsRoomDependencies): MlsRoom {
    return new MlsRoom(deps);
  }

  /** Restaure une room depuis le store transactionnel. */
  public static async restore(groupId: Uint8Array, deps: MlsRoomDependencies): Promise<MlsRoom> {
    const room = MlsRoom.open(deps);
    await room.queue.run("restore", async () => {
      const key = snapshotKeyFromGroupId(groupId);
      const snapshot = await deps.store.read(key);
      if (!snapshot) {
        throw new RoomError("SNAPSHOT_MISMATCH", "Snapshot introuvable");
      }

      const decoded = decodeRoomSnapshot(snapshot);
      if (decoded.meta.engine.name !== deps.engine.engine.name) {
        throw new RoomError(
          "SNAPSHOT_MISMATCH",
          `Snapshot produit par « ${decoded.meta.engine.name} », cette room utilise « ${deps.engine.engine.name} »`,
        );
      }

      room.meta = {
        groupId: decoded.meta.groupId,
        epoch: decoded.meta.epoch,
        kind: decoded.meta.kind,
        memberCount: decoded.meta.memberCount,
        removed: decoded.meta.removed,
        revision: decoded.meta.revision,
        snapshotKey: key,
      };
    });
    return room;
  }

  public get lifecycle(): RoomLifecycleState {
    if (this.disposed) return "disposed";
    if (!this.meta) return "empty";
    if (this.meta.removed) return "removed";
    if (this.pending) return "commit-pending";
    return "ready";
  }

  public get isReady(): boolean {
    return this.meta !== undefined && !this.meta.removed && !this.disposed;
  }

  public get groupId(): Uint8Array {
    return this.requireMeta().groupId.slice();
  }

  public get epoch(): bigint {
    return this.requireMeta().epoch;
  }

  public get kind(): RoomKind {
    return this.requireMeta().kind;
  }

  public get memberCount(): number {
    return this.requireMeta().memberCount;
  }

  public get isRemoved(): boolean {
    return this.meta?.removed === true;
  }

  public get hasPendingCommit(): boolean {
    return this.pending !== undefined;
  }

  public createGroup(input: {
    readonly kind?: RoomKind;
    readonly groupId?: Uint8Array;
    readonly publicPackage: Uint8Array;
    readonly privatePackage: Uint8Array;
  }): Promise<void> {
    return this.queue.run("createGroup", async () => {
      this.assertEmpty();
      await this.createGroupWithPrivatePackage(input);
    });
  }

  /** Crée une room en consommant un KeyPackage géré par le service local. */
  public createGroupFromKeyPackage<Credential>(input: {
    readonly packageService: MlsKeyPackageService<Credential>;
    readonly packageId: string;
    readonly reservationId: string;
    readonly kind?: RoomKind;
    readonly groupId?: Uint8Array;
  }): Promise<void> {
    return this.queue.run("createGroupFromKeyPackage", async () => {
      this.assertEmpty();
      const reserved = input.packageService.reserve(input.packageId, input.reservationId);
      await input.packageService.validate(input.packageId);
      await input.packageService.consume(
        input.packageId,
        input.reservationId,
        async (privatePackage) => {
          await this.createGroupWithPrivatePackage({
            ...(input.kind === undefined ? {} : { kind: input.kind }),
            ...(input.groupId === undefined ? {} : { groupId: input.groupId }),
            publicPackage: reserved.publicPackage,
            privatePackage,
          });
        },
      );
    });
  }

  public joinGroup(input: {
    readonly welcome: Uint8Array;
    readonly publicPackage: Uint8Array;
    readonly privatePackage: Uint8Array;
  }): Promise<void> {
    return this.queue.run("joinGroup", async () => {
      this.assertEmpty();
      await this.joinGroupWithPrivatePackage(input);
    });
  }

  /** Rejoint une room en consommant le KeyPackage privé local une seule fois. */
  public joinGroupFromKeyPackage<Credential>(input: {
    readonly packageService: MlsKeyPackageService<Credential>;
    readonly packageId: string;
    readonly reservationId: string;
    readonly welcome: Uint8Array;
  }): Promise<void> {
    return this.queue.run("joinGroupFromKeyPackage", async () => {
      this.assertEmpty();
      const reserved = input.packageService.reserve(input.packageId, input.reservationId);
      await input.packageService.validate(input.packageId);
      await input.packageService.consume(
        input.packageId,
        input.reservationId,
        async (privatePackage) => {
          await this.joinGroupWithPrivatePackage({
            welcome: input.welcome,
            publicPackage: reserved.publicPackage,
            privatePackage,
          });
        },
      );
    });
  }

  public addMembers(publicKeyPackages: Uint8Array | readonly Uint8Array[]): Promise<RoomCommit> {
    const packages = Array.isArray(publicKeyPackages) ? publicKeyPackages : [publicKeyPackages];
    return this.inGroup("addMembers", async (engineState, meta) => {
      if (packages.length === 0) {
        throw new RoomError("INVALID_INPUT", "Aucun KeyPackage à ajouter");
      }
      if (meta.kind === "direct" && meta.memberCount + packages.length > DIRECT_ROOM_MAX_MEMBERS) {
        throw new RoomError(
          "POLICY_VIOLATION",
          "Une conversation directe ne peut pas dépasser deux membres",
        );
      }

      return this.hold(
        await this.deps.engine.addMembers(
          engineState,
          packages.map((value) => value.slice()),
        ),
      );
    });
  }

  public removeMember(memberIndex: number): Promise<RoomCommit> {
    return this.inGroup("removeMember", async (engineState, meta) => {
      if (!Number.isInteger(memberIndex) || memberIndex < 0) {
        throw new RoomError("INVALID_INPUT", "memberIndex doit être un entier positif ou nul");
      }
      if (meta.kind === "direct") {
        throw new RoomError(
          "POLICY_VIOLATION",
          "On ne retire pas un membre d'une conversation directe",
        );
      }
      return this.hold(await this.deps.engine.removeMember(engineState, memberIndex));
    });
  }

  public update(): Promise<RoomCommit> {
    return this.inGroup("update", async (engineState) =>
      this.hold(await this.deps.engine.update(engineState)),
    );
  }

  public members(): Promise<readonly RoomMember[]> {
    return this.queue.run("members", async () => {
      const meta = this.requireActiveMeta();
      const engineState = await this.readEngineState(meta);
      return this.deps.engine.members(engineState);
    });
  }

  public send(
    content: RoomMessageContent,
    options?: { readonly authenticatedData?: Uint8Array },
  ): Promise<Uint8Array> {
    return this.inGroup("send", async (engineState, meta) => {
      const { message, next } = await this.deps.engine.encrypt(
        engineState,
        content,
        options?.authenticatedData?.slice(),
      );
      await this.persistUpdate(meta, next);
      return message;
    });
  }

  public receive(message: Uint8Array): Promise<RoomReceiveResult> {
    return this.queue.run("receive", async () => {
      const meta = this.requireActiveMeta();
      this.assertNoPending();
      const engineState = await this.readEngineState(meta);
      const policy = this.policyFor(meta);
      const result = await this.deps.engine.receive(engineState, message.slice(), policy);
      await this.persistUpdate(meta, result.next);
      return toReceiveResult(result);
    });
  }

  public catchUp(commits: readonly Uint8Array[]): Promise<RoomReceiveResult[]> {
    return this.queue.run("catchUp", async () => {
      const meta = this.requireActiveMeta();
      this.assertNoPending();
      const engineState = await this.readEngineState(meta);
      const policy = this.policyFor(meta);
      const { results, next } = await this.deps.engine.catchUp(
        engineState,
        commits.map((commit) => commit.slice()),
        policy,
      );
      await this.persistUpdate(meta, next);
      return results.map(toReceiveResult);
    });
  }

  public confirm(): Promise<void> {
    return this.settle("confirm", (pending) => [pending.onAccept, pending.onReject]);
  }

  public reject(): Promise<void> {
    return this.settle("reject", (pending) => [pending.onReject, pending.onAccept]);
  }

  public dispose(): void {
    this.disposed = true;
    this.queue.dispose();
    const pending = this.pending;
    this.pending = undefined;
    this.meta = undefined;
    this.wipePendingCommit(pending);
  }

  /** Efface les deux états alternatifs conservés pendant un commit local. */
  private wipePendingCommit(pending: PendingCommit | undefined): void {
    if (!pending) return;
    this.secrets.wipe(pending.onAccept.engineState);
    this.secrets.wipe(pending.onReject.engineState);
  }

  private settle(
    operation: "confirm" | "reject",
    order: (pending: PendingCommit) => [EngineGroupState, EngineGroupState],
  ): Promise<void> {
    return this.queue.run(operation, async () => {
      const pending = this.pending;
      if (!pending) {
        throw new RoomError("NO_PENDING_COMMIT", "Aucun commit en attente");
      }
      const meta = this.requireActiveMeta();
      const [adopted, discarded] = order(pending);
      await this.persistUpdate(meta, adopted);
      this.pending = undefined;
      this.secrets.wipe(discarded.engineState);
    });
  }

  private hold(step: EngineCommitResult): RoomCommit {
    this.pending = { onAccept: step.onAccept, onReject: step.onReject };
    return { commit: step.commit, welcome: step.welcome } as RoomCommit;
  }

  private inGroup<T>(
    operation: string,
    fn: (engineState: Uint8Array, meta: RoomMeta) => Promise<T>,
  ): Promise<T> {
    return this.queue.run(operation, async () => {
      const meta = this.requireActiveMeta();
      this.assertNoPending();
      const engineState = await this.readEngineState(meta);
      return fn(engineState, meta);
    });
  }

  private async persistNew(group: EngineGroupState): Promise<void> {
    const key = snapshotKeyFromGroupId(group.groupId);
    const snapshot = encodeRoomSnapshot(group, 1);
    await persistBeforeExpose(this.deps.store, key, undefined, snapshot, undefined);
    this.meta = {
      groupId: group.groupId.slice(),
      epoch: group.epoch,
      kind: group.kind,
      memberCount: group.memberCount,
      removed: group.removed === true,
      revision: 1,
      snapshotKey: key,
    };
  }

  private async createGroupWithPrivatePackage(input: {
    readonly kind?: RoomKind;
    readonly groupId?: Uint8Array;
    readonly publicPackage: Uint8Array;
    readonly privatePackage: Uint8Array;
  }): Promise<void> {
    const kind = input.kind ?? "group";
    const groupId = input.groupId?.slice() ?? this.randomBytes(16);

    try {
      const group = await this.deps.engine.createGroup({
        groupId,
        kind,
        publicPackage: input.publicPackage.slice(),
        privatePackage: input.privatePackage.slice(),
      });
      await this.persistNew(group);
    } finally {
      this.secrets.wipe(input.privatePackage);
    }
  }

  private async joinGroupWithPrivatePackage(input: {
    readonly welcome: Uint8Array;
    readonly publicPackage: Uint8Array;
    readonly privatePackage: Uint8Array;
  }): Promise<void> {
    try {
      const group = await this.deps.engine.joinGroup({
        welcome: input.welcome.slice(),
        publicPackage: input.publicPackage.slice(),
        privatePackage: input.privatePackage.slice(),
      });
      await this.persistNew(group);
    } finally {
      this.secrets.wipe(input.privatePackage);
    }
  }

  private async persistUpdate(meta: RoomMeta, group: EngineGroupState): Promise<void> {
    const nextRevision = meta.revision + 1;
    const snapshot = encodeRoomSnapshot(group, nextRevision);
    await persistBeforeExpose(
      this.deps.store,
      meta.snapshotKey,
      meta.revision,
      snapshot,
      undefined,
    );
    this.meta = {
      groupId: group.groupId.slice(),
      epoch: group.epoch,
      kind: group.kind,
      memberCount: group.memberCount,
      removed: group.removed === true,
      revision: nextRevision,
      snapshotKey: meta.snapshotKey,
    };
  }

  private async readEngineState(meta: RoomMeta): Promise<Uint8Array> {
    const snapshot = await this.deps.store.read(meta.snapshotKey);
    if (!snapshot) {
      throw new RoomError("NOT_READY", "Aucun état de groupe");
    }
    return toEngineGroupState(snapshot).engineState;
  }

  private policyFor(meta: RoomMeta): EngineReceivePolicy {
    return {
      maxMembers: meta.kind === "direct" ? DIRECT_ROOM_MAX_MEMBERS : undefined,
      allowRemove: meta.kind !== "direct",
    } as EngineReceivePolicy;
  }

  private requireMeta(): RoomMeta {
    if (this.disposed) throw new RoomError("DISPOSED", "La room est fermée");
    if (!this.meta) throw new RoomError("NOT_READY", "La room n'a pas encore de groupe");
    return this.meta;
  }

  private requireActiveMeta(): RoomMeta {
    const meta = this.requireMeta();
    if (meta.removed) throw new RoomError("REMOVED", "Vous avez été retiré de ce groupe");
    return meta;
  }

  private assertEmpty(): void {
    if (this.disposed) throw new RoomError("DISPOSED", "La room est fermée");
    if (this.meta) throw new RoomError("ALREADY_READY", "Cette room a déjà un groupe");
  }

  private assertNoPending(): void {
    if (this.pending) {
      throw new RoomError(
        "COMMIT_PENDING",
        "Un commit est en attente : appelez confirm() ou reject()",
      );
    }
  }
}

function toReceiveResult(result: {
  readonly kind: RoomReceiveResult["kind"];
  readonly content: RoomMessageContent;
  readonly authenticatedData?: Uint8Array;
  readonly senderIndex?: number;
  readonly rejected: boolean;
  readonly reason?: RoomReceiveResult["reason"];
  readonly removed: boolean;
}): RoomReceiveResult {
  return {
    kind: result.kind,
    content: result.content,
    ...(result.authenticatedData ? { authenticatedData: result.authenticatedData.slice() } : {}),
    ...(result.senderIndex !== undefined ? { senderIndex: result.senderIndex } : {}),
    rejected: result.rejected,
    ...(result.reason ? { reason: result.reason } : {}),
    removed: result.removed,
  };
}
