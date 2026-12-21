import { v4 as uuid } from "uuid";

import type { MayBePromise } from "./types.js";
import type { MlsImpl, MlsKeyPackage } from "./mls-engine-impl.js";
import { FunctionRunner } from "./utils/function-runner.js";

// ===========================================================================
// Types standardisés
// ===========================================================================

/** Nature d'une conversation. Un "direct" est limité à deux membres. */
export type RoomKind = "direct" | "group";

export const DIRECT_ROOM_MAX_MEMBERS = 2;

// ===========================================================================
// Erreurs
// ===========================================================================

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

/** Seule erreur que la room laisse sortir ; l'erreur d'origine est dans `cause`. */
export class RoomError extends Error {
  public readonly code: RoomErrorCode;

  public constructor(code: RoomErrorCode, message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "RoomError";
    this.code = code;
  }
}

// ===========================================================================
// Contrat avec les moteurs
// ===========================================================================

/** Copie portable d'une room : à stocker, chiffrée, pour la restaurer plus tard. */
export interface MlsEngineAdapterSnapshot {
  /** Identifie le moteur et le format de `state` : une restauration avec un autre moteur est refusée. */
  readonly engine: { name: string; version: string };
  readonly groupId: Uint8Array;
  readonly epoch: bigint;
  readonly kind: RoomKind;
  readonly memberCount: number;
  /**
   * Vrai si ce membre a été retiré du groupe. `state` est alors vide (secrets effacés) et
   * `epoch` est la dernière epoch dont il a fait partie.
   */
  readonly removed?: boolean;
  readonly state: Uint8Array;
}

export type MlsEngineAdapterSnapshotLight = Omit<MlsEngineAdapterSnapshot, "state">;

/** Un membre du groupe. `index` identifie la feuille ; il est réutilisé quand un membre est retiré. */
export interface MlsEngineAdapterMember {
  readonly index: number;
  readonly identity: Uint8Array;
}

/** Ce qu'il faut distribuer après une modification du groupe. */
export interface MlsEngineAdapterCommit {
  /** À envoyer aux membres DÉJÀ présents. */
  readonly commit: Uint8Array;
  /** À envoyer uniquement aux NOUVEAUX membres (présent après un ajout). */
  readonly welcome?: Uint8Array;
}

export interface MlsEngineAdapterReceivePolicy {
  /** Si défini, le moteur doit refuser tout message qui ferait dépasser ce nombre de membres. */
  readonly maxMembers?: number;
  /** Si `false`, le moteur doit refuser tout commit ou proposal qui retire un membre. */
  readonly allowRemove?: boolean;
}

/**
 * Pourquoi un message n'a pas été appliqué :
 * - `stale` : commit d'une epoch passée (rejeu tardif) ;
 * - `future` : commit d'une epoch à venir (il manque des commits intermédiaires) ;
 * - `policy` : refusé par la politique de la room ;
 * - `sender-removed` : message d'un membre retiré depuis (il a gardé les clés d'une ancienne epoch).
 */
export type MlsEngineAdapterRejection = "stale" | "future" | "policy" | "sender-removed";

export interface MlsEngineAdapterReceive {
  readonly kind: "application" | "commit" | "proposal";
  readonly content: { text?: string }; // Uint8Array;
  readonly authenticatedData?: Uint8Array;
  readonly senderIndex?: number;
  /** Vrai si la politique de la room a refusé le message (l'epoch ne change pas). */
  readonly rejected: boolean;
  /** Renseigné quand `rejected` est vrai. */
  readonly reason?: MlsEngineAdapterRejection;
  /** Vrai si ce message est le commit qui RETIRE ce membre du groupe. */
  readonly removed: boolean;
  readonly next: MlsEngineAdapterSnapshot;
}

export type MlsEngineAdapterReceived = Omit<MlsEngineAdapterReceive, "next">;

// ===========================================================================
// Classe abstraite
// ===========================================================================

interface PendingCommit {
  onAccept: MlsEngineAdapterSnapshot;
  onReject: MlsEngineAdapterSnapshot;
}

/**
 * Résultat d'un commit : l'état si le serveur l'accepte (`onAccept`) et celui à
 * adopter s'il le refuse (`onReject`, même epoch mais ratchet d'émission avancé).
 */
export interface MlsEngineAdapterEngineCommit {
  readonly commit: Uint8Array;
  readonly welcome?: Uint8Array;
  readonly onAccept: MlsEngineAdapterSnapshot;
  readonly onReject: MlsEngineAdapterSnapshot;
}

export interface MlsEngineAdapterOptions {
  readonly impl: MlsImpl;

  store: {
    snapshot: {
      write: (snapshot: MlsEngineAdapterSnapshot) => MayBePromise<void>;
      read: (groupId: Uint8Array) => MayBePromise<MlsEngineAdapterSnapshot | undefined>;
    };
  };
}

/**
 * Efface en place le contenu d'un tableau d'octets en le remplissant de zéros (zeroization).
 * Utilisé notamment pour nettoyer des données sensibles (clés, secrets) en mémoire.
 *
 * @param bytes - Le tableau d'octets à effacer (ignoré s'il est `undefined`).
 * @returns Le même tableau rempli de zéros, ou `undefined`.
 */
export const wipe = (bytes: Uint8Array | undefined) => bytes?.fill(0);

export abstract class MlsEngineAdapter {
  runner = new FunctionRunner();

  public abstract engine: MlsEngineAdapterSnapshot["engine"];
  private state?: MlsEngineAdapterSnapshotLight;
  private pending?: PendingCommit;

  constructor(
    public readonly impl: MlsImpl,
    public readonly store: MlsEngineAdapterOptions["store"],
  ) {}

  // -------------------------------------------------------------------------
  // Lecture
  // -------------------------------------------------------------------------

  /** Vrai une fois le groupe créé, rejoint ou restauré. */
  public get isReady(): boolean {
    return this.state !== undefined;
  }

  public get groupId(): Uint8Array {
    return this.requireMeta().groupId.slice();
  }

  /** Identifiant du groupe en base64, pratique comme clé de stockage ou de routage. */
  public get id(): string {
    let binary = "";
    for (const byte of this.requireMeta().groupId) binary += String.fromCharCode(byte);
    return btoa(binary);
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

  /** Vrai si ce membre a été retiré : plus aucune opération n'est possible sur cette room. */
  public get isRemoved(): boolean {
    return this.state?.removed === true;
  }

  public get hasPendingCommit(): boolean {
    return this.pending !== undefined;
  }

  /** Room vide : appelez ensuite `createGroup` ou `joinGroup`. */
  static async open(_optins: MlsEngineAdapterOptions): Promise<MlsEngineAdapter> {
    throw new RoomError("ENGINE_FAILURE", "Method not implemented! Use derived class");
  }

  static async restore(
    _groupId: Uint8Array,
    _optins: MlsEngineAdapterOptions,
  ): Promise<MlsEngineAdapter> {
    throw new RoomError("ENGINE_FAILURE", "Method not implemented! Use derived class");
  }

  // -------------------------------------------------------------------------
  // Persistance et libération
  // -------------------------------------------------------------------------

  /** À appeler par les fabriques des moteurs concrets (`restore`). */
  protected restoreSnapshot(groupId: Uint8Array): Promise<void> {
    return this.runner.run("restoreSnapshot", async () => {
      this.assertEmpty();

      const snapshot = await this.store.snapshot.read(groupId);

      if (!snapshot) {
        throw new RoomError("SNAPSHOT_MISMATCH", "Snapshot introuvable");
      }

      if (snapshot.engine.name !== this.engine.name) {
        throw new RoomError(
          "SNAPSHOT_MISMATCH",
          `Snapshot produit par « ${snapshot.engine.name} », cette room utilise « ${this.engine.name} »`,
        );
      }

      await this.adopt(snapshot);
    });
  }

  // -------------------------------------------------------------------------
  // Création et adhésion
  // -------------------------------------------------------------------------

  public async createGroup(
    input: {
      readonly keyPackage?: MlsKeyPackage;
      readonly kind?: RoomKind;
      /** Défaut : 16 octets aléatoires. */
      readonly groupId?: Uint8Array;
    } = {},
  ): Promise<void> {
    const keyPackage = input.keyPackage ?? (await this.impl.generateKeyPackage());
    const groupId = input.groupId?.slice() ?? new TextEncoder().encode(uuid());

    return this.runner.run("createGroup", async () => {
      this.assertEmpty();

      const snapshot = await this.engineCreate({
        groupId,
        keyPackage,
        kind: input.kind ?? "group",
      });

      await this.adopt(snapshot);
    });
  }

  public joinGroup(input: {
    readonly welcome: Uint8Array;
    readonly keyPackage: MlsKeyPackage;
  }): Promise<void> {
    return this.runner.run("joinGroup", async () => {
      this.assertEmpty();
      await this.adopt(await this.engineJoin(input));
    });
  }

  // -------------------------------------------------------------------------
  // Composition du groupe (renvoient un commit EN ATTENTE : confirm() / reject())
  // -------------------------------------------------------------------------

  public addMembers(publicKeyPackages: Uint8Array | Uint8Array[]): Promise<MlsEngineAdapterCommit> {
    return this.inGroup("addMembers", async (state, meta) => {
      publicKeyPackages = Array.isArray(publicKeyPackages)
        ? publicKeyPackages
        : [publicKeyPackages];

      if (publicKeyPackages.length === 0) {
        throw new RoomError("INVALID_INPUT", "Aucun KeyPackage à ajouter");
      }

      if (
        meta.kind === "direct" &&
        meta.memberCount + publicKeyPackages.length > DIRECT_ROOM_MAX_MEMBERS
      ) {
        throw new RoomError(
          "POLICY_VIOLATION",
          "Une conversation directe ne peut pas dépasser deux membres",
        );
      }

      return this.hold(
        await this.engineAddMembers(
          state,
          publicKeyPackages.map((k) => k.slice()),
        ),
      );
    });
  }

  /**
   * Retire un membre (voir `members()` pour connaître les indices). Le commit renouvelle aussi
   * les clés de l'émetteur (UpdatePath), sans quoi le membre retiré garderait accès au groupe.
   */
  public removeMember(memberIndex: number): Promise<MlsEngineAdapterCommit> {
    return this.inGroup("removeMember", async (state, meta) => {
      if (!Number.isInteger(memberIndex) || memberIndex < 0) {
        throw new RoomError("INVALID_INPUT", "memberIndex doit être un entier positif ou nul");
      }

      if (meta.kind === "direct") {
        throw new RoomError(
          "POLICY_VIOLATION",
          "On ne retire pas un membre d'une conversation directe",
        );
      }

      return this.hold(await this.engineRemoveMember(state, memberIndex));
    });
  }

  /** Liste les membres actuels. Utilisable pendant qu'un commit est en attente. */
  public members(): Promise<readonly MlsEngineAdapterMember[]> {
    return this.runner.run("members", async () => {
      this.assertActive(this.requireMeta());
      return this.engineMembers(await this.readState());
    });
  }

  // -------------------------------------------------------------------------
  // Messages
  // -------------------------------------------------------------------------

  /** Chiffre un message d'application ; renvoie le message à distribuer. */
  public send(
    content: MlsEngineAdapterReceive["content"],
    options?: { authenticatedData?: Uint8Array },
  ): Promise<Uint8Array> {
    const blob = new TextEncoder().encode(JSON.stringify(content));

    return this.inGroup("send", async (state) => {
      const { message, next } = await this.engineEncrypt(state, blob, options?.authenticatedData);
      await this.adopt(next);
      return message;
    });
  }

  /** Traite un message reçu (application, commit ou proposal). */
  public receive(message: Uint8Array): Promise<MlsEngineAdapterReceived> {
    return this.runner.run("receive", () => this.receiveNow(message));
  }

  /**
   * Traite un message dans l'opération en cours de la file d'exécution. À n'appeler que depuis
   * une opération déjà lancée (ex. `catchUp`) : `receive()` se mettrait en file derrière elle.
   */
  protected receiveNow(message: Uint8Array): Promise<MlsEngineAdapterReceived> {
    return this.inGroupNow(async (state, meta) => {
      const policy: MlsEngineAdapterReceivePolicy = {
        maxMembers: meta.kind === "direct" ? DIRECT_ROOM_MAX_MEMBERS : undefined,
        allowRemove: meta.kind !== "direct",
      };
      const { next, ...received } = await this.engineReceive(state, message.slice(), policy);

      await this.adopt(next);

      return received as MlsEngineAdapterReceived;
    });
  }

  /**
   * Rattrape plusieurs commits MLS, éventuellement reçus dans le désordre. Une seule opération
   * de la file : aucun `send()` ni autre appel ne s'intercale entre deux epochs. S'arrête après
   * le commit qui retire ce membre.
   */
  public catchUp(commits: readonly Uint8Array[]): Promise<MlsEngineAdapterReceived[]> {
    return this.runner.run("catchUp", async () => {
      this.assertActive(this.requireMeta());
      return this.engineCatchUp(commits);
    });
  }

  /** Renouvelle les clés de l'émetteur (commit vide). */
  public update(): Promise<MlsEngineAdapterCommit> {
    return this.inGroup("update", async (state) => this.hold(await this.engineUpdate(state)));
  }

  /** Le serveur a accepté le commit en attente : on passe à l'epoch suivante. */
  public confirm(): Promise<void> {
    return this.settle("confirm", (pending) => [pending.onAccept, pending.onReject]);
  }

  /** Le serveur a refusé le commit en attente : on reste dans l'epoch courante. */
  public reject(): Promise<void> {
    return this.settle("reject", (pending) => [pending.onReject, pending.onAccept]);
  }

  // -------------------------------------------------------------------------
  // Interne
  // -------------------------------------------------------------------------

  private requireMeta(): MlsEngineAdapterSnapshotLight {
    if (!this.state) throw new RoomError("NOT_READY", "La room n'a pas encore de groupe");
    return this.state;
  }

  private assertActive(meta: MlsEngineAdapterSnapshotLight): void {
    if (meta.removed) throw new RoomError("REMOVED", "Vous avez été retiré de ce groupe");
  }

  private assertEmpty(): void {
    if (this.state) throw new RoomError("ALREADY_READY", "Cette room a déjà un groupe");
  }

  /**
   * Seuls points d'accès à l'état sérialisé. Par défaut il reste en mémoire ;
   * les redéfinir permettrait de le déporter (IndexedDB, fichier...) et de ne
   * garder en mémoire que les métadonnées. Les moteurs reçoivent l'état en
   * lecture seule : ils ne doivent ni le modifier ni le conserver.
   */
  protected async readState(): Promise<Uint8Array> {
    const snapshot = await this.store.snapshot.read(this.requireMeta().groupId);
    if (!snapshot) throw new RoomError("NOT_READY", "Aucun état de groupe");

    return snapshot.state;
  }

  private async adopt(snapshot: MlsEngineAdapterSnapshot): Promise<void> {
    const groupId = snapshot.groupId.slice();

    await this.store.snapshot.write({ ...snapshot, groupId });

    const preState: MlsEngineAdapterSnapshotLight = Object.assign({}, snapshot, { state: null });
    this.state = { ...preState, groupId };

    // TODO: wipe(snapshot.state);
  }

  private settle(
    operation: string,
    order: (pending: PendingCommit) => [MlsEngineAdapterSnapshot, MlsEngineAdapterSnapshot],
  ): Promise<void> {
    return this.runner.run(operation, async () => {
      const pending = this.pending;
      if (!pending) throw new RoomError("NO_PENDING_COMMIT", "Aucun commit en attente");

      const [adopted, discarded] = order(pending);
      // Si l'écriture échoue, le commit reste en attente : confirm()/reject() peut être rejoué.
      await this.adopt(adopted);
      this.pending = undefined;
      wipe(discarded.state);
    });
  }

  /** Opération sur un groupe existant, sans commit en attente. */
  private inGroup<T>(
    operation: string,
    fn: (state: Uint8Array, meta: MlsEngineAdapterSnapshotLight) => Promise<T>,
  ): Promise<T> {
    return this.runner.run(operation, () => this.inGroupNow(fn));
  }

  private async inGroupNow<T>(
    fn: (state: Uint8Array, meta: MlsEngineAdapterSnapshotLight) => Promise<T>,
  ): Promise<T> {
    const meta = this.requireMeta();
    this.assertActive(meta);

    if (this.pending) {
      throw new RoomError(
        "COMMIT_PENDING",
        "Un commit est en attente : appelez confirm() ou reject()",
      );
    }

    return fn(await this.readState(), meta);
  }

  private hold(step: MlsEngineAdapterEngineCommit): MlsEngineAdapterCommit {
    this.pending = { onAccept: step.onAccept, onReject: step.onReject };
    return { commit: step.commit, welcome: step.welcome };
  }

  // -------------------------------------------------------------------------
  // Primitives à fournir par chaque moteur (tout est binaire)
  // -------------------------------------------------------------------------

  protected abstract engineCreate(input: {
    groupId: Uint8Array;
    kind: RoomKind;
    keyPackage: MlsKeyPackage;
  }): Promise<MlsEngineAdapterSnapshot>;

  protected abstract engineAddMembers(
    state: Uint8Array,
    publicKeyPackages: Uint8Array[],
  ): Promise<MlsEngineAdapterEngineCommit>;

  protected abstract engineJoin(input: {
    welcome: Uint8Array;
    keyPackage: MlsKeyPackage;
  }): Promise<MlsEngineAdapterSnapshot>;

  protected abstract engineRemoveMember(
    state: Uint8Array,
    memberIndex: number,
  ): Promise<MlsEngineAdapterEngineCommit>;

  protected abstract engineUpdate(state: Uint8Array): Promise<MlsEngineAdapterEngineCommit>;

  protected abstract engineMembers(state: Uint8Array): Promise<MlsEngineAdapterMember[]>;

  protected abstract engineEncrypt(
    state: Uint8Array,
    content: Uint8Array,
    authenticatedData?: Uint8Array,
  ): Promise<{ message: Uint8Array; next: MlsEngineAdapterSnapshot }>;

  protected abstract engineReceive(
    state: Uint8Array,
    message: Uint8Array,
    policy: MlsEngineAdapterReceivePolicy,
  ): Promise<MlsEngineAdapterReceive>;

  /**
   * Rattrape plusieurs epochs à partir de commits éventuellement reçus dans
   * le désordre. Les commits sont appliqués dans l'ordre de leur epoch.
   * */
  protected abstract engineCatchUp(
    commits: readonly Uint8Array<ArrayBufferLike>[],
  ): Promise<MlsEngineAdapterReceived[]>;
}
