/**
 * Génère des octets déterministes uniquement pour les tests.
 *
 * Cette fonction ne doit jamais être utilisée dans le code de production ni
 * pour générer un secret, une clé ou un nonce cryptographique.
 */
export function deterministicBytes(seed: number, length: number): Uint8Array {
  if (!Number.isInteger(seed) || seed < 0) throw new Error("seed invalide");
  if (!Number.isInteger(length) || length < 0) throw new Error("length invalide");

  let state = seed >>> 0;
  const result = new Uint8Array(length);

  for (let index = 0; index < result.length; index += 1) {
    state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
    result[index] = state >>> 24;
  }

  return result;
}
