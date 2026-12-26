import test from "node:test";
import assert from "node:assert/strict";
import {
  addSong,
  createRoom,
  createStore,
  joinRoom,
  moveSong,
  requireHost,
  skipCurrent,
  startPlayback,
  updateSettings,
} from "../server/rooms.js";

function meta(id, title) {
  return {
    videoId: id,
    title,
    thumbnail: `https://i.ytimg.com/vi/${id}/hqdefault.jpg`,
    author: "test",
  };
}

test("rooms stay isolated and host actions need the host token", () => {
  const store = createStore();
  const roomA = createRoom(store, "ห้องเอ");
  const roomB = createRoom(store, "ห้องบี");
  assert.notEqual(roomA.id, roomB.id);
  assert.throws(() => requireHost(roomA, roomB.hostToken), /เจ้าของห้อง/);
  requireHost(roomA, roomA.hostToken);
});

test("song limits and pause are enforced per guest", () => {
  const store = createStore();
  const room = createRoom(store, "ทดสอบ");
  const guest = joinRoom(room, "มิน");
  updateSettings(room, { songLimit: 1 });
  addSong(room, guest, meta("aaaaaaaaaaa", "เพลงหนึ่ง"));
  assert.throws(() => addSong(room, guest, meta("bbbbbbbbbbb", "เพลงสอง")), /สูงสุด 1/);
  updateSettings(room, { accepting: false });
  const other = joinRoom(room, "นนท์");
  assert.throws(() => addSong(room, other, meta("ccccccccccc", "เพลงสาม")), /หยุดรับเพลง/);
});

test("play starts the queue and skip advances after playback has started", () => {
  const store = createStore();
  const room = createRoom(store, "คิว");
  const guest = joinRoom(room, "ฟ้า");
  addSong(room, guest, meta("aaaaaaaaaaa", "หนึ่ง"));
  addSong(room, guest, meta("bbbbbbbbbbb", "สอง"));
  assert.equal(room.current, null);
  startPlayback(room);
  assert.equal(room.current.title, "หนึ่ง");
  skipCurrent(room);
  assert.equal(room.current.title, "สอง");
});

test("host can reorder the waiting queue", () => {
  const store = createStore();
  const room = createRoom(store, "เรียง");
  const guest = joinRoom(room, "ต้น");
  updateSettings(room, { songLimit: 5 });
  addSong(room, guest, meta("aaaaaaaaaaa", "หนึ่ง"));
  addSong(room, guest, meta("bbbbbbbbbbb", "สอง"));
  moveSong(room, room.queue[1].id, "up");
  assert.equal(room.queue[0].title, "สอง");
});
