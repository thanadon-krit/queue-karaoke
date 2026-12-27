import test from "node:test";
import assert from "node:assert/strict";
import { queueList, publicState, waitingCount, nextGuestSlot, isGuestSlot } from "../lib/room-view.js";

test("queueList sorts songs by order", () => {
  const list = queueList({
    queue: {
      bbbbbbbb: { title: "สอง", order: 20, addedAt: 2 },
      aaaaaaaa: { title: "หนึ่ง", order: 10, addedAt: 1 },
    },
  });
  assert.deepEqual(
    list.map((song) => song.title),
    ["หนึ่ง", "สอง"],
  );
});

test("waitingCount uses guestSongs slots", () => {
  const room = publicState("ABC123", {
    name: "ทดสอบ",
    hostUid: "host",
    songLimit: 3,
    guestSongs: { guest1: { 0: "songaaaa", 1: "songbbbb" } },
    queue: {},
  });
  assert.equal(waitingCount(room, "guest1"), 2);
  assert.equal(waitingCount(room, "guest2"), 0);
  assert.equal(nextGuestSlot(room, "guest1"), "2");
  assert.equal(isGuestSlot("2"), true);
  assert.equal(isGuestSlot("restored"), false);
});
