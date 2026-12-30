import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import {
  assertFails,
  assertSucceeds,
  initializeTestEnvironment,
} from "@firebase/rules-unit-testing";
import { ref, set, update, get } from "firebase/database";

const PROJECT_ID = "demo-kuerong";
let env;

before(async () => {
  env = await initializeTestEnvironment({
    projectId: PROJECT_ID,
    database: {
      host: "127.0.0.1",
      port: 9000,
      rules: readFileSync(new URL("../database.rules.json", import.meta.url), "utf8"),
    },
  });
  await env.withSecurityRulesDisabled(async (context) => {
    await set(ref(context.database(), "private/ownerCode"), "trial-owner");
  });
});

after(async () => {
  await env?.cleanup();
});

function roomPayload(hostUid) {
  const stamp = Date.now();
  return {
    name: "ห้องทดสอบ",
    hostUid,
    accepting: true,
    songLimit: 3,
    playbackStarted: false,
    notice: "",
    createdAt: stamp,
    updatedAt: stamp,
  };
}

test("strangers cannot list rooms or read the owner code", async () => {
  const stranger = env.unauthenticatedContext();
  await assertFails(get(ref(stranger.database(), "rooms")));
  await assertFails(get(ref(stranger.database(), "private/ownerCode")));
});

test("owner can create a room and guests cannot take host controls", async () => {
  const host = env.authenticatedContext("host-user");
  const guest = env.authenticatedContext("guest-user");
  const other = env.authenticatedContext("other-user");

  await assertFails(set(ref(host.database(), "ownerGate/host-user"), "wrong-code"));
  await assertSucceeds(set(ref(host.database(), "ownerGate/host-user"), "trial-owner"));
  await assertSucceeds(set(ref(host.database(), "rooms/ROOM01"), roomPayload("host-user")));

  await assertSucceeds(get(ref(guest.database(), "rooms/ROOM01")));
  await assertFails(set(ref(other.database(), "rooms/ROOM02"), roomPayload("other-user")));

  await assertSucceeds(
    set(ref(guest.database(), "rooms/ROOM01/guests/guest-user"), {
      nickname: "มิ้น",
      joinedAt: Date.now(),
    }),
  );
  await assertFails(update(ref(guest.database(), "rooms/ROOM01"), { songLimit: 1, accepting: false }));
  await assertFails(set(ref(guest.database(), "rooms/ROOM01/hostUid"), "guest-user"));
  await assertFails(update(ref(guest.database(), "rooms/ROOM01"), { playbackStarted: true }));
  await assertSucceeds(update(ref(host.database(), "rooms/ROOM01"), { songLimit: 2, accepting: false }));
  await assertSucceeds(update(ref(host.database(), "rooms/ROOM01"), { accepting: true }));

  const songId = "songid01";
  await assertSucceeds(set(ref(guest.database(), "rooms/ROOM01/guestSongs/guest-user/0"), songId));
  await assertSucceeds(
    set(ref(guest.database(), `rooms/ROOM01/queue/${songId}`), {
      id: songId,
      videoId: "RXZ5X_LGX9Q",
      title: "ใจสั่งมา",
      thumbnail: "",
      author: "LOSO",
      durationSec: 240,
      karaoke: false,
      requestedBy: "guest-user",
      nickname: "มิ้น",
      addedAt: Date.now(),
      order: Date.now(),
      slot: "0",
    }),
  );
  await assertFails(set(ref(guest.database(), "rooms/ROOM01/guestSongs/guest-user/2"), "songid02"));
  await assertSucceeds(set(ref(guest.database(), "rooms/ROOM01/queue/songid01"), null));
  await assertSucceeds(set(ref(guest.database(), "rooms/ROOM01/guestSongs/guest-user/0"), null));
  await assertSucceeds(set(ref(guest.database(), "rooms/ROOM01/guestSongs/guest-user/0"), songId));
  await assertSucceeds(
    set(ref(guest.database(), "rooms/ROOM01/queue/songid01"), {
      id: songId,
      videoId: "RXZ5X_LGX9Q",
      title: "ใจสั่งมา",
      thumbnail: "",
      author: "LOSO",
      durationSec: 240,
      karaoke: false,
      requestedBy: "guest-user",
      nickname: "มิ้น",
      addedAt: Date.now(),
      order: Date.now(),
      slot: "0",
    }),
  );
  await assertSucceeds(
    set(ref(host.database(), "rooms/ROOM01/guests/host-user"), {
      nickname: "เจ้าของห้อง",
      joinedAt: Date.now(),
    }),
  );
  await assertSucceeds(
    set(ref(host.database(), "rooms/ROOM01/queue/restored1"), {
      id: "restored1",
      videoId: "dQw4w9WgXcQ",
      title: "เพลงกู้คืน",
      thumbnail: "",
      author: "ทดสอบ",
      durationSec: 200,
      karaoke: true,
      requestedBy: "host-user",
      nickname: "เจ้าของห้อง",
      addedAt: Date.now(),
      order: Date.now(),
      slot: "restored",
    }),
  );
  await assertFails(
    set(ref(guest.database(), "rooms/ROOM01/queue/guestrest"), {
      id: "guestrest",
      videoId: "oHg5SJYRHA0",
      title: "เพลงแขก",
      thumbnail: "",
      author: "ทดสอบ",
      durationSec: 200,
      karaoke: true,
      requestedBy: "guest-user",
      nickname: "มิ้น",
      addedAt: Date.now(),
      order: Date.now(),
      slot: "restored",
    }),
  );
  await assertFails(update(ref(guest.database(), "rooms/ROOM01"), { updatedAt: Date.now(), notice: "" }));
  await assertSucceeds(set(ref(guest.database(), "rooms/ROOM01/updatedAt"), Date.now()));
  await assertFails(
    set(ref(guest.database(), "rooms/ROOM01/current"), {
      id: songId,
      videoId: "RXZ5X_LGX9Q",
      title: "ใจสั่งมา",
      requestedBy: "guest-user",
      nickname: "มิ้น",
    }),
  );
  await assertSucceeds(
    set(ref(host.database(), "rooms/ROOM01/current"), {
      id: songId,
      videoId: "RXZ5X_LGX9Q",
      title: "ใจสั่งมา",
      requestedBy: "guest-user",
      nickname: "มิ้น",
    }),
  );
  await assertFails(
    set(ref(guest.database(), "rooms/ROOM01/playback"), {
      songId,
      currentTime: 12,
      playing: true,
      updatedAt: Date.now(),
    }),
  );
  await assertSucceeds(
    set(ref(host.database(), "rooms/ROOM01/playback"), {
      songId,
      currentTime: 12,
      playing: true,
      updatedAt: Date.now(),
    }),
  );
  await assertFails(set(ref(guest.database(), "rooms/ROOM01"), null));
  await assertSucceeds(set(ref(host.database(), "rooms/ROOM01"), null));
});
