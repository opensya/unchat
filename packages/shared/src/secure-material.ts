/** Port de génération d'octets issus d'une source d'aléa cryptographique sûre. */
export interface SecureRandomPort {
  randomBytes(length: number): Uint8Array;
}

/** Port de protection des secrets représentés par des octets JavaScript. */
export interface SecretMaterialPort {
  /** Efface le buffer fourni en place, avec une garantie best-effort. */
  wipe(bytes: Uint8Array | undefined): void;

  /** Exécute une opération puis efface le secret, y compris en cas d'erreur. */
  withSecret<T>(bytes: Uint8Array, operation: (secret: Uint8Array) => T): T;

  /** Variante asynchrone de `withSecret`, adaptée aux primitives Web Crypto. */
  withSecretAsync<T>(bytes: Uint8Array, operation: (secret: Uint8Array) => Promise<T>): Promise<T>;
}

/** Effacement en place d'un buffer sensible. Le runtime JavaScript reste best-effort. */
export function wipeBytes(bytes: Uint8Array | undefined): void {
  bytes?.fill(0);
}

/** Implémentation par défaut du port de protection mémoire. */
export const bestEffortSecretMaterial: SecretMaterialPort = {
  wipe: wipeBytes,
  withSecret<T>(bytes: Uint8Array, operation: (secret: Uint8Array) => T): T {
    try {
      return operation(bytes);
    } finally {
      wipeBytes(bytes);
    }
  },
  async withSecretAsync<T>(
    bytes: Uint8Array,
    operation: (secret: Uint8Array) => Promise<T>,
  ): Promise<T> {
    try {
      return await operation(bytes);
    } finally {
      wipeBytes(bytes);
    }
  },
};

/**
 * Encapsule un secret octet par octet et impose une consommation explicite.
 *
 * La classe ne prétend pas contrôler les copies faites par le moteur ou par le
 * runtime. Elle réduit seulement la durée de vie du buffer qu'elle possède.
 */
export class SecretBuffer {
  private bytes: Uint8Array | undefined;

  public constructor(bytes: Uint8Array) {
    this.bytes = bytes.slice();
  }

  public get isDisposed(): boolean {
    return this.bytes === undefined;
  }

  /** Retourne une copie temporaire pour une vérification sans consommer le secret. */
  public copy(): Uint8Array {
    return this.requireBytes().slice();
  }

  /** Utilise le secret puis le consomme, même si l'opération échoue. */
  public consume<T>(operation: (secret: Uint8Array) => T): T {
    const bytes = this.requireBytes();
    try {
      return operation(bytes);
    } finally {
      wipeBytes(bytes);
      this.bytes = undefined;
    }
  }

  /** Variante asynchrone de `consume`. */
  public async consumeAsync<T>(operation: (secret: Uint8Array) => Promise<T>): Promise<T> {
    const bytes = this.requireBytes();
    try {
      return await operation(bytes);
    } finally {
      wipeBytes(bytes);
      this.bytes = undefined;
    }
  }

  /** Efface le buffer conservé et rend toute utilisation ultérieure impossible. */
  public dispose(): void {
    wipeBytes(this.bytes);
    this.bytes = undefined;
  }

  private requireBytes(): Uint8Array {
    if (!this.bytes) throw new Error("Le matériel secret a déjà été consommé");
    return this.bytes;
  }
}
