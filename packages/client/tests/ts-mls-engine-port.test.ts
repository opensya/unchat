import { describe, expect, it } from "vitest";
import { unsafeTestingAuthenticationService } from "ts-mls";

import { TsMlsEnginePort, TsMlsKeyPackageProvider } from "../src/mls/index.js";

describe("adaptateur ts-mls", () => {
  it("crée une room, ajoute un membre et échange un message", async () => {
    const provider = new TsMlsKeyPackageProvider<{ deviceId: string }>();
    const alicePackage = await provider.generate({ credential: { deviceId: "alice" } });
    const bobPackage = await provider.generate({ credential: { deviceId: "bob" } });

    await provider.validate({
      credential: { deviceId: "alice" },
      publicPackage: alicePackage.publicPackage,
      privatePackage: alicePackage.privatePackage,
    });
    await provider.validate({
      credential: { deviceId: "bob" },
      publicPackage: bobPackage.publicPackage,
      privatePackage: bobPackage.privatePackage,
    });

    const alice = await TsMlsEnginePort.create({
      authService: unsafeTestingAuthenticationService,
      identity: "alice",
    });
    const bob = await TsMlsEnginePort.create({
      authService: unsafeTestingAuthenticationService,
      identity: "bob",
    });

    const aliceGroup = await alice.createGroup({
      groupId: new Uint8Array([1, 2, 3]),
      kind: "group",
      publicPackage: alicePackage.publicPackage,
      privatePackage: alicePackage.privatePackage,
    });
    expect(aliceGroup.memberCount).toBe(1);

    const commit = await alice.addMembers(aliceGroup.engineState, [bobPackage.publicPackage]);
    expect(commit.welcome).toBeDefined();
    if (commit.welcome === undefined) {
      throw new Error("Le commit de test doit contenir un Welcome");
    }
    const bobGroup = await bob.joinGroup({
      welcome: commit.welcome,
      publicPackage: bobPackage.publicPackage,
      privatePackage: bobPackage.privatePackage,
    });
    expect(bobGroup.memberCount).toBe(2);

    const sent = await bob.encrypt(bobGroup.engineState, { text: "Bonjour Alice" });
    const received = await alice.receive(commit.onAccept.engineState, sent.message, {
      maxMembers: 2,
      allowRemove: false,
    });

    expect(received.kind).toBe("application");
    expect(received.rejected).toBe(false);
    expect(received.content).toEqual({ text: "Bonjour Alice" });
    expect(received.senderIndex).toBe(1);
    expect(received.next.epoch).toBe(commit.onAccept.epoch);
  });
});
