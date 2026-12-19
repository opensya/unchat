/** Encode des octets en hexadécimal pour s'en servir comme clé de Map. */
const toHex = (bytes: Uint8Array): string =>
  Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * Stockage en mémoire clé/valeur avec des clés Uint8Array comparées par contenu.
 *
 * Une `Map<Uint8Array, V>` compare les clés par référence : deux tableaux
 * identiques en contenu mais distincts en mémoire sont deux clés différentes,
 * donc `get(new Uint8Array([1, 2]))` ne retrouverait jamais la valeur.
 * On indexe donc par la version hexadécimale de la clé.
 */
export class BytesKeyedStore<V> implements Iterable<[Uint8Array, V]> {
  private readonly entries_ = new Map<string, { key: Uint8Array; value: V }>();

  get size(): number {
    return this.entries_.size;
  }

  set(key: Uint8Array, value: V): this {
    // Copie de la clé : modifier le tableau d'origine ensuite ne corrompt rien.
    this.entries_.set(toHex(key), { key: key.slice(), value });
    return this;
  }

  get(key: Uint8Array): V | undefined {
    return this.entries_.get(toHex(key))?.value;
  }

  has(key: Uint8Array): boolean {
    return this.entries_.has(toHex(key));
  }

  delete(key: Uint8Array): boolean {
    return this.entries_.delete(toHex(key));
  }

  clear(): void {
    this.entries_.clear();
  }

  *keys(): IterableIterator<Uint8Array> {
    for (const { key } of this.entries_.values()) yield key.slice();
  }

  *values(): IterableIterator<V> {
    for (const { value } of this.entries_.values()) yield value;
  }

  *entries(): IterableIterator<[Uint8Array, V]> {
    for (const { key, value } of this.entries_.values()) yield [key.slice(), value];
  }

  [Symbol.iterator](): IterableIterator<[Uint8Array, V]> {
    return this.entries();
  }
}
