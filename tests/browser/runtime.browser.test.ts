import { expect, test } from "vitest";

test("le navigateur expose Web Crypto", async () => {
  expect(globalThis.crypto?.subtle).toBeDefined();

  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode("unchat"));
  expect(digest.byteLength).toBe(32);
});
