const encoder = new TextEncoder();
const cryptoApi = globalThis.crypto;
const checks = [];

if (!cryptoApi?.subtle || !cryptoApi.getRandomValues) {
  console.error(
    JSON.stringify({ runtime: runtimeName(), error: "Web Crypto indisponible" }, null, 2),
  );
  process.exitCode = 1;
} else {
  await check("CSPRNG", async () => {
    const bytes = new Uint8Array(32);
    cryptoApi.getRandomValues(bytes);
    if (bytes.every((byte) => byte === 0)) throw new Error("sortie nulle");
  });

  await check("SHA-256", async () => {
    const digest = await cryptoApi.subtle.digest("SHA-256", encoder.encode("unchat"));
    if (new Uint8Array(digest).length !== 32) throw new Error("taille inattendue");
  });

  await check("HMAC", async () => {
    const key = await cryptoApi.subtle.importKey(
      "raw",
      encoder.encode("unchat-hmac-key"),
      { name: "HMAC", hash: "SHA-256" },
      false,
      ["sign", "verify"],
    );
    const signature = await cryptoApi.subtle.sign("HMAC", key, encoder.encode("unchat"));
    if (!(await cryptoApi.subtle.verify("HMAC", key, signature, encoder.encode("unchat"))))
      throw new Error("vérification échouée");
  });

  await check("HKDF", async () => {
    const keyMaterial = await cryptoApi.subtle.importKey(
      "raw",
      encoder.encode("unchat-hkdf-key"),
      "HKDF",
      false,
      ["deriveBits"],
    );
    const bits = await cryptoApi.subtle.deriveBits(
      { name: "HKDF", hash: "SHA-256", salt: new Uint8Array(16), info: encoder.encode("unchat") },
      keyMaterial,
      256,
    );
    if (new Uint8Array(bits).length !== 32) throw new Error("taille inattendue");
  });

  await check("AES-GCM", async () => {
    const key = await cryptoApi.subtle.generateKey({ name: "AES-GCM", length: 128 }, true, [
      "encrypt",
      "decrypt",
    ]);
    const iv = cryptoApi.getRandomValues(new Uint8Array(12));
    const plaintext = encoder.encode("unchat plaintext");
    const ciphertext = await cryptoApi.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
    const cleartext = await cryptoApi.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    if (new TextDecoder().decode(cleartext) !== "unchat plaintext")
      throw new Error("déchiffrement incorrect");
    const exported = await cryptoApi.subtle.exportKey("raw", key);
    await cryptoApi.subtle.importKey("raw", exported, { name: "AES-GCM" }, false, ["decrypt"]);
  });

  await check("X25519", async () => {
    const keyPair = await cryptoApi.subtle.generateKey({ name: "X25519" }, true, ["deriveBits"]);
    const publicKey = await cryptoApi.subtle.exportKey("spki", keyPair.publicKey);
    await cryptoApi.subtle.importKey("spki", publicKey, { name: "X25519" }, false, []);
  });

  await check("Ed25519", async () => {
    const keyPair = await cryptoApi.subtle.generateKey({ name: "Ed25519" }, true, [
      "sign",
      "verify",
    ]);
    const signature = await cryptoApi.subtle.sign(
      "Ed25519",
      keyPair.privateKey,
      encoder.encode("unchat"),
    );
    if (
      !(await cryptoApi.subtle.verify(
        "Ed25519",
        keyPair.publicKey,
        signature,
        encoder.encode("unchat"),
      ))
    )
      throw new Error("vérification échouée");
    const publicKey = await cryptoApi.subtle.exportKey("spki", keyPair.publicKey);
    await cryptoApi.subtle.importKey("spki", publicKey, { name: "Ed25519" }, false, ["verify"]);
  });

  console.log(JSON.stringify({ runtime: runtimeName(), checks }, null, 2));
  if (checks.some(({ status }) => status === "failed")) process.exitCode = 1;
}

function runtimeName() {
  if (typeof process !== "undefined" && process.release?.name)
    return `${process.release.name} ${process.version}`;
  return globalThis.navigator?.userAgent ?? "runtime inconnu";
}

async function check(name, operation) {
  try {
    await operation();
    checks.push({ name, status: "passed" });
  } catch (error) {
    checks.push({ name, status: "failed", error: String(error) });
  }
}
