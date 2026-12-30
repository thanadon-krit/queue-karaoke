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
    queue: {
      songaaaa: { id: "songaaaa", title: "หนึ่ง", order: 1, addedAt: 1, requestedBy: "guest1", slot: "0" },
      songbbbb: { id: "songbbbb", title: "สอง", order: 2, addedAt: 2, requestedBy: "guest1", slot: "1" },
    },
  });
  assert.equal(waitingCount(room, "guest1"), 2);
  assert.equal(waitingCount(room, "guest2"), 0);
  assert.equal(nextGuestSlot(room, "guest1"), "2");
  assert.equal(isGuestSlot("2"), true);
  assert.equal(isGuestSlot(0), true);
  assert.equal(isGuestSlot("restored"), false);
});

test("guest slot arrays with holes free the removed song", () => {
  const room = publicState("ABC123", {
    name: "ทดสอบ",
    hostUid: "host",
    songLimit: 3,
    guestSongs: { guest1: ["songaaaa", null, "songcccc"] },
    queue: {
      songaaaa: { id: "songaaaa", title: "หนึ่ง", order: 1, addedAt: 1, requestedBy: "guest1", slot: "0" },
      songcccc: { id: "songcccc", title: "สาม", order: 3, addedAt: 3, requestedBy: "guest1", slot: "2" },
    },
  });
  assert.equal(waitingCount(room, "guest1"), 2);
  assert.equal(nextGuestSlot(room, "guest1"), "1");
});

test("stale slots from finished songs do not keep the limit full", () => {
  const room = publicState("ABC123", {
    name: "ทดสอบ",
    hostUid: "host",
    songLimit: 3,
    guestSongs: { guest1: { 0: "goneaaaa", 1: "songbbbb", 2: "songcccc" } },
    queue: {
      songbbbb: { id: "songbbbb", title: "สอง", order: 2, addedAt: 2, requestedBy: "guest1", slot: "1" },
      songcccc: { id: "songcccc", title: "สาม", order: 3, addedAt: 3, requestedBy: "guest1", slot: "2" },
    },
  });
  assert.equal(waitingCount(room, "guest1"), 2);
  assert.equal(nextGuestSlot(room, "guest1"), "0");
});
