import { unsafeTestingAuthenticationService } from "ts-mls";

import { TsMlsImpl } from "./ts-mls/ts-mls-impl.js";
import { TsMlsRoom } from "./ts-mls/ts-mls-room.js";
import type { MlsRoomOptions, MlsRoomSnapshot } from "./room/mls-room.js";
import { BytesKeyedStore } from "./memory.js";

export const db = new BytesKeyedStore<MlsRoomSnapshot>();

const store: MlsRoomOptions["store"] = {
  shnapshot: {
    read(groupId) {
      return db.get(groupId);
    },
    write(shnapshot) {
      db.set(shnapshot.groupId, shnapshot);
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

const aliceRoom = await TsMlsRoom.open({ impl: alice, store });
await aliceRoom.createGroup();

const result = await aliceRoom.addMembers(bobK.publicPackage);

aliceRoom.confirm();
const message = await aliceRoom.send({ text: "hello" });

const bobRoom = await TsMlsRoom.open({ impl: bob, store });
await bobRoom.joinGroup({ welcome: result.welcome!, keyPackage: bobK });

const receive = await bobRoom.receive(message);
console.log(receive.content);
