import { describe, expect, it } from "vitest";

import { noopLogger } from "../../packages/shared/src/logger.js";
import { deterministicBytes } from "../helpers/deterministic-bytes.js";

describe("infrastructure de tests", () => {
  it("produit des fixtures déterministes sans aléa du runtime", () => {
    expect(deterministicBytes(42, 8)).toEqual(deterministicBytes(42, 8));
    expect(deterministicBytes(42, 8)).not.toEqual(deterministicBytes(43, 8));
  });

  it("fournit un logger silencieux par défaut", () => {
    expect(() => noopLogger.info({ event: "test.completed" })).not.toThrow();
  });
});
