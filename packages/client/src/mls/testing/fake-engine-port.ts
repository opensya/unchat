import { RoomError } from "../room-error.js";
import type {
  EngineCommitResult,
  EngineGroupState,
  EngineReceivePolicy,
  EngineReceiveResult,
  MlsEnginePort,
} from "../engine-port.js";
import type { RoomKind, RoomMember, RoomMessageContent } from "../room-types.js";

interface FakeState {
  readonly groupId: Uint8Array;
  readonly epoch: bigint;
  readonly kind: RoomKind;
  readonly members: RoomMember[];
  readonly removed: boolean;
  readonly messages: Array<{ readonly content: RoomMessageContent; readonly senderIndex: number }>;
}

/**
 * Moteur factice pour les tests d'orchestration de MlsRoom.
 * Il n'implémente pas MLS : il simule les transitions d'état attendues.
 */
export class FakeMlsEnginePort implements MlsEnginePort {
  public readonly engine = { name: "fake-mls", version: "0.0.0" } as const;
  private localIndex = 0;

  public async createGroup(input: {
    readonly groupId: Uint8Array;
    readonly kind: RoomKind;
    readonly publicPackage: Uint8Array;
    readonly privatePackage: Uint8Array;
  }): Promise<EngineGroupState> {
    assertNonEmpty(input.publicPackage, "publicPackage");
    assertNonEmpty(input.privatePackage, "privatePackage");
    const state: FakeState = {
      groupId: input.groupId.slice(),
      epoch: 0n,
      kind: input.kind,
      members: [{ index: 0, identity: new TextEncoder().encode("local") }],
      removed: false,
      messages: [],
    };
    this.localIndex = 0;
    return this.toGroupState(state);
  }

  public async joinGroup(input: {
    readonly welcome: Uint8Array;
    readonly publicPackage: Uint8Array;
    readonly privatePackage: Uint8Array;
  }): Promise<EngineGroupState> {
    assertNonEmpty(input.welcome, "welcome");
    assertNonEmpty(input.publicPackage, "publicPackage");
    assertNonEmpty(input.privatePackage, "privatePackage");
    const decoded = decodeWelcome(input.welcome);
    const state: FakeState = {
      groupId: decoded.groupId,
      epoch: decoded.epoch,
      kind: decoded.kind,
      members: decoded.members,
      removed: false,
      messages: [],
    };
    this.localIndex = state.members.length - 1;
    return this.toGroupState(state);
  }

  public async addMembers(
    engineState: Uint8Array,
    publicKeyPackages: readonly Uint8Array[],
  ): Promise<EngineCommitResult> {
    const state = decodeState(engineState);
    const members = [...state.members];
    for (const pkg of publicKeyPackages) {
      assertNonEmpty(pkg, "publicKeyPackage");
      members.push({
        index: nextIndex(members),
        identity: new TextEncoder().encode(`member-${members.length}`),
      });
    }

    const onAccept: FakeState = {
      ...state,
      epoch: state.epoch + 1n,
      members,
    };
    const onReject: FakeState = { ...state, epoch: state.epoch };

    return {
      commit: encodeCommit({ type: "add", epoch: state.epoch, members }),
      welcome: encodeWelcome(onAccept),
      onAccept: this.toGroupState(onAccept),
      onReject: this.toGroupState(onReject),
    };
  }

  public async removeMember(
    engineState: Uint8Array,
    memberIndex: number,
  ): Promise<EngineCommitResult> {
    const state = decodeState(engineState);
    if (!state.members.some((member) => member.index === memberIndex)) {
      throw new RoomError("INVALID_INPUT", `Aucun membre à l'indice ${memberIndex}`);
    }
    if (memberIndex === this.localIndex) {
      throw new RoomError("INVALID_INPUT", "Un membre ne peut pas se retirer lui-même");
    }

    const members = state.members.filter((member) => member.index !== memberIndex);
    const onAccept: FakeState = {
      ...state,
      epoch: state.epoch + 1n,
      members,
    };
    return {
      commit: encodeCommit({ type: "remove", epoch: state.epoch, memberIndex }),
      onAccept: this.toGroupState(onAccept),
      onReject: this.toGroupState(state),
    };
  }

  public async update(engineState: Uint8Array): Promise<EngineCommitResult> {
    const state = decodeState(engineState);
    const onAccept: FakeState = { ...state, epoch: state.epoch + 1n };
    return {
      commit: encodeCommit({ type: "update", epoch: state.epoch }),
      onAccept: this.toGroupState(onAccept),
      onReject: this.toGroupState(state),
    };
  }

  public async members(engineState: Uint8Array): Promise<readonly RoomMember[]> {
    return decodeState(engineState).members.map((member) => ({
      index: member.index,
      identity: member.identity.slice(),
    }));
  }

  public async encrypt(
    engineState: Uint8Array,
    content: RoomMessageContent,
    authenticatedData?: Uint8Array,
  ): Promise<{ readonly message: Uint8Array; readonly next: EngineGroupState }> {
    const state = decodeState(engineState);
    const next: FakeState = {
      ...state,
      messages: [...state.messages, { content, senderIndex: this.localIndex }],
    };
    return {
      message: encodeApplication({
        content,
        senderIndex: this.localIndex,
        epoch: state.epoch,
        authenticatedData,
      }),
      next: this.toGroupState(next),
    };
  }

  public async receive(
    engineState: Uint8Array,
    message: Uint8Array,
    policy: EngineReceivePolicy,
  ): Promise<EngineReceiveResult> {
    const state = decodeState(engineState);
    const decoded = decodeMessage(message);

    if (decoded.kind === "commit") {
      if (decoded.epoch < state.epoch) {
        return rejected("commit", "stale", state);
      }
      if (decoded.epoch > state.epoch) {
        return rejected("commit", "future", state);
      }
      if (decoded.type === "remove" && policy.allowRemove === false) {
        return rejected("commit", "policy", state);
      }

      let members = state.members;
      if (decoded.type === "add" && decoded.members) {
        members = decoded.members;
        if (policy.maxMembers !== undefined && members.length > policy.maxMembers) {
          return rejected("commit", "policy", state);
        }
      }
      if (decoded.type === "remove" && decoded.memberIndex !== undefined) {
        members = members.filter((member) => member.index !== decoded.memberIndex);
      }

      const removed = decoded.type === "remove" && decoded.memberIndex === this.localIndex;
      const next: FakeState = {
        ...state,
        epoch: state.epoch + 1n,
        members,
        removed,
      };
      return {
        kind: "commit",
        content: {},
        rejected: false,
        removed,
        next: this.toGroupState(next),
      };
    }

    const next: FakeState = {
      ...state,
      messages: [
        ...state.messages,
        { content: decoded.content, senderIndex: decoded.senderIndex },
      ],
    };
    return {
      kind: "application",
      content: decoded.content,
      ...(decoded.authenticatedData
        ? { authenticatedData: decoded.authenticatedData.slice() }
        : {}),
      senderIndex: decoded.senderIndex,
      rejected: false,
      removed: false,
      next: this.toGroupState(next),
    };
  }

  public async catchUp(
    engineState: Uint8Array,
    commits: readonly Uint8Array[],
    policy: EngineReceivePolicy,
  ): Promise<{ readonly results: readonly EngineReceiveResult[]; readonly next: EngineGroupState }> {
    let current = engineState.slice();
    const results: EngineReceiveResult[] = [];

    const ordered = commits
      .map((bytes, index) => ({ bytes, index, epoch: decodeMessage(bytes).epoch }))
      .sort((a, b) =>
        a.epoch < b.epoch ? -1 : a.epoch > b.epoch ? 1 : a.index - b.index,
      );

    for (const item of ordered) {
      const result = await this.receive(current, item.bytes, policy);
      results.push(result);
      current = encodeState(fromGroupState(result.next));
      if (result.removed) break;
    }

    return { results, next: this.toGroupState(decodeState(current)) };
  }

  private toGroupState(state: FakeState): EngineGroupState {
    return {
      engine: this.engine,
      groupId: state.groupId.slice(),
      epoch: state.epoch,
      kind: state.kind,
      memberCount: state.members.length,
      ...(state.removed ? { removed: true } : {}),
      engineState: encodeState(state),
    };
  }
}

function rejected(
  kind: "commit",
  reason: "stale" | "future" | "policy",
  state: FakeState,
): EngineReceiveResult {
  return {
    kind,
    content: {},
    rejected: true,
    reason,
    removed: false,
    next: {
      engine: { name: "fake-mls", version: "0.0.0" },
      groupId: state.groupId.slice(),
      epoch: state.epoch,
      kind: state.kind,
      memberCount: state.members.length,
      engineState: encodeState(state),
    },
  };
}

function assertNonEmpty(value: Uint8Array, label: string): void {
  if (!(value instanceof Uint8Array) || value.length === 0) {
    throw new RoomError("INVALID_INPUT", `${label} invalide`);
  }
}

function nextIndex(members: readonly RoomMember[]): number {
  let max = -1;
  for (const member of members) max = Math.max(max, member.index);
  return max + 1;
}

function encodeState(state: FakeState): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      groupId: bytesToBase64(state.groupId),
      epoch: state.epoch.toString(),
      kind: state.kind,
      members: state.members.map((member) => ({
        index: member.index,
        identity: bytesToBase64(member.identity),
      })),
      removed: state.removed,
      messages: state.messages,
    }),
  );
}

function decodeState(bytes: Uint8Array): FakeState {
  const value = JSON.parse(new TextDecoder().decode(bytes)) as {
    groupId: string;
    epoch: string;
    kind: RoomKind;
    members: Array<{ index: number; identity: string }>;
    removed: boolean;
    messages: Array<{ content: RoomMessageContent; senderIndex: number }>;
  };
  return {
    groupId: base64ToBytes(value.groupId),
    epoch: BigInt(value.epoch),
    kind: value.kind,
    members: value.members.map((member) => ({
      index: member.index,
      identity: base64ToBytes(member.identity),
    })),
    removed: value.removed,
    messages: value.messages,
  };
}

function fromGroupState(group: EngineGroupState): FakeState {
  return decodeState(group.engineState);
}

function encodeWelcome(state: FakeState): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      type: "welcome",
      groupId: bytesToBase64(state.groupId),
      epoch: state.epoch.toString(),
      kind: state.kind,
      members: state.members.map((member) => ({
        index: member.index,
        identity: bytesToBase64(member.identity),
      })),
    }),
  );
}

function decodeWelcome(bytes: Uint8Array): {
  groupId: Uint8Array;
  epoch: bigint;
  kind: RoomKind;
  members: RoomMember[];
} {
  const value = JSON.parse(new TextDecoder().decode(bytes)) as {
    groupId: string;
    epoch: string;
    kind: RoomKind;
    members: Array<{ index: number; identity: string }>;
  };
  return {
    groupId: base64ToBytes(value.groupId),
    epoch: BigInt(value.epoch),
    kind: value.kind,
    members: value.members.map((member) => ({
      index: member.index,
      identity: base64ToBytes(member.identity),
    })),
  };
}

function encodeCommit(value: {
  type: "add" | "remove" | "update";
  epoch: bigint;
  members?: RoomMember[];
  memberIndex?: number;
}): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      kind: "commit",
      type: value.type,
      epoch: value.epoch.toString(),
      members: value.members?.map((member) => ({
        index: member.index,
        identity: bytesToBase64(member.identity),
      })),
      memberIndex: value.memberIndex,
    }),
  );
}

function encodeApplication(value: {
  content: RoomMessageContent;
  senderIndex: number;
  epoch: bigint;
  authenticatedData?: Uint8Array;
}): Uint8Array {
  return new TextEncoder().encode(
    JSON.stringify({
      kind: "application",
      content: value.content,
      senderIndex: value.senderIndex,
      epoch: value.epoch.toString(),
      authenticatedData: value.authenticatedData
        ? bytesToBase64(value.authenticatedData)
        : undefined,
    }),
  );
}

function decodeMessage(bytes: Uint8Array): {
  kind: "commit" | "application";
  type?: "add" | "remove" | "update";
  epoch: bigint;
  content: RoomMessageContent;
  senderIndex: number;
  members?: RoomMember[];
  memberIndex?: number;
  authenticatedData?: Uint8Array;
} {
  const value = JSON.parse(new TextDecoder().decode(bytes)) as {
    kind: "commit" | "application";
    type?: "add" | "remove" | "update";
    epoch: string;
    content?: RoomMessageContent;
    senderIndex?: number;
    members?: Array<{ index: number; identity: string }>;
    memberIndex?: number;
    authenticatedData?: string;
  };
  return {
    kind: value.kind,
    type: value.type,
    epoch: BigInt(value.epoch),
    content: value.content ?? {},
    senderIndex: value.senderIndex ?? 0,
    members: value.members?.map((member) => ({
      index: member.index,
      identity: base64ToBytes(member.identity),
    })),
    memberIndex: value.memberIndex,
    authenticatedData: value.authenticatedData
      ? base64ToBytes(value.authenticatedData)
      : undefined,
  };
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary);
}

function base64ToBytes(value: string): Uint8Array {
  const binary = atob(value);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}
