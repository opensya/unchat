import { describe, expect, it, vi } from "vitest";

import { KeyPackageError } from "../../packages/shared/src/key-package.js";
import { MlsKeyPackageService } from "../../packages/client/src/key-package/mls-key-package-service.js";
import { DEFAULT_MLS_CIPHERSUITE } from "../../packages/shared/src/crypto.js";
import type { MlsKeyPackageProvider } from "../../packages/shared/src/key-package.js";

interface TestCredential {
  readonly deviceId: string;
}

const credential: TestCredential = { deviceId: "device-a" };

function createProvider(): MlsKeyPackageProvider<TestCredential> {
  return {
    ciphersuite: DEFAULT_MLS_CIPHERSUITE,
    async generate() {
      return {
        publicPackage: new Uint8Array([1, 2, 3]),
        privatePackage: new Uint8Array([4, 5, 6]),
      };
    },
    async validate({ publicPackage, privatePackage }) {
      if (publicPackage[0] !== 1 || privatePackage[0] !== 4) {
        throw new Error("incoherent");
      }
    },
  };
}

function createService(now = 1_000) {
  let clock = now;
  const service = new MlsKeyPackageService(createProvider(), {
    idSource: { randomBytes: (length) => new Uint8Array(length).fill(7) },
    verifyCredential: vi.fn(async () => undefined),
    now: () => clock,
    packageTtlMs: 100,
  });
  return { service, advance: (value: number) => (clock = value) };
}

describe("MlsKeyPackageService", () => {
  it("génère et publie uniquement la partie publique", async () => {
    const { service } = createService();

    const published = await service.generate({ credential });

    expect(published.state).toBe("available");
    expect(published.publicPackage).toEqual(new Uint8Array([1, 2, 3]));
    expect(published).not.toHaveProperty("privatePackage");
    await expect(service.validate(published.packageId)).resolves.toMatchObject({
      state: "available",
    });
  });

  it("refuse un KeyPackage dont les parties ne correspondent pas", async () => {
    const provider = createProvider();
    provider.validate = async () => {
      throw new Error("mismatch");
    };
    const service = new MlsKeyPackageService(provider, {
      idSource: { randomBytes: (length) => new Uint8Array(length).fill(3) },
      verifyCredential: async () => undefined,
    });

    await expect(service.generate({ credential })).rejects.toMatchObject({
      code: "INCONSISTENT_PACKAGE",
    });
  });

  it("réserve et consomme un KeyPackage une seule fois", async () => {
    const { service } = createService();
    const published = await service.generate({ credential });
    service.reserve(published.packageId, "reservation-a");

    const consumed = await service.consume(
      published.packageId,
      "reservation-a",
      async (privatePackage) => {
        expect(privatePackage).toEqual(new Uint8Array([4, 5, 6]));
        return "welcome-appliqué";
      },
    );

    expect(consumed).toBe("welcome-appliqué");
    expect(service.publish(published.packageId).state).toBe("consumed");
    await expect(
      service.consume(published.packageId, "reservation-a", async () => undefined),
    ).rejects.toMatchObject({ code: "INVALID_STATE" });
  });

  it("expire un package réservé et empêche sa réutilisation", async () => {
    const { service, advance } = createService();
    const published = await service.generate({ credential });
    service.reserve(published.packageId, "reservation-a");

    advance(1_100);
    expect(service.expire()).toBe(1);
    expect(service.publish(published.packageId).state).toBe("expired");
    await expect(
      service.consume(published.packageId, "reservation-a", async () => undefined),
    ).rejects.toMatchObject({ code: "EXPIRED" });
  });

  it("refuse une réservation incorrecte et permet la révocation", async () => {
    const { service } = createService();
    const published = await service.generate({ credential });
    service.reserve(published.packageId, "reservation-a");

    expect(() => service.reserve(published.packageId, "reservation-b")).toThrowError(
      new KeyPackageError("INVALID_STATE", "Le KeyPackage n'est pas disponible"),
    );
    expect(service.revoke(published.packageId).state).toBe("revoked");
  });
});
