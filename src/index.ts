import { unsafeTestingAuthenticationService } from "ts-mls";

import { TsMlsImpl } from "./ts-mls/ts-mls-engine-impl.js";
import { TsMlsEngineAdapter } from "./ts-mls/ts-mls-engine-adapter.js";
import type { MlsEngineAdapterOptions, MlsEngineAdapterSnapshot } from "./mls-engine-adapter.js";
import { BytesKeyedStore } from "./memory.js";

export const db = new BytesKeyedStore<MlsEngineAdapterSnapshot>();

const store: MlsEngineAdapterOptions["store"] = {
  snapshot: {
    read(groupId) {
      return db.get(groupId);
    },
    write(snapshot) {
      db.set(snapshot.groupId, snapshot);
    },
  },
};

const alice = await TsMlsImpl.create({
  authService: unsafeTestingAuthenticationService,
  identity: "alice",
});

const bob = await TsMlsImpl.create({
  authService: unsafeTestingAuthenticationService,
  identity: "bob",
});
const bobK = await bob.generateKeyPackage();

const aliceRoom = await TsMlsEngineAdapter.open({ impl: alice, store });
await aliceRoom.createGroup();

const result = await aliceRoom.addMembers(bobK.publicPackage);

await aliceRoom.confirm();
const message = await aliceRoom.send({ text: "hello" });

const bobRoom = await TsMlsEngineAdapter.open({ impl: bob, store });
await bobRoom.joinGroup({ welcome: result.welcome!, keyPackage: bobK });

const receive = await bobRoom.receive(message);
console.log(receive.content);
