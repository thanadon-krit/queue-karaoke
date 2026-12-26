import { randomBytes, randomUUID } from "node:crypto";

const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_QUEUE = 80;
const MAX_GUESTS = 60;
const ROOM_IDLE_MS = 12 * 60 * 60 * 1000;

function now() {
  return Date.now();
}

function cleanText(value, max) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function makeRoomId(existing) {
  for (let attempt = 0; attempt < 20; attempt += 1) {
    let id = "";
    const bytes = randomBytes(6);
    for (const byte of bytes) id += ROOM_ALPHABET[byte % ROOM_ALPHABET.length];
    if (!existing.has(id)) return id;
  }
  throw new Error("สร้างรหัสห้องไม่สำเร็จ");
}

function token() {
  return randomBytes(24).toString("hex");
}

function publicSong(song) {
  return {
    id: song.id,
    videoId: song.videoId,
    title: song.title,
    thumbnail: song.thumbnail,
    author: song.author,
    durationSec: song.durationSec || 0,
    karaoke: Boolean(song.karaoke),
    requestedBy: song.requestedBy,
    nickname: song.nickname,
    addedAt: song.addedAt,
  };
}

export function createStore() {
  return {
    rooms: new Map(),
  };
}

export function publicState(room) {
  return {
    id: room.id,
    name: room.name,
    accepting: room.accepting,
    songLimit: room.songLimit,
    playbackStarted: room.playbackStarted,
    current: room.current ? publicSong(room.current) : null,
    queue: room.queue.map(publicSong),
    notice: room.notice,
    guestCount: room.guests.size,
    updatedAt: room.updatedAt,
  };
}

function touch(room) {
  room.updatedAt = now();
  room.lastActiveAt = room.updatedAt;
}

function findGuestByToken(room, guestToken) {
  if (!guestToken) return null;
  for (const guest of room.guests.values()) {
    if (guest.token === guestToken) return guest;
  }
  return null;
}

export function createRoom(store, name) {
  const roomName = cleanText(name, 40);
  if (!roomName) {
    const error = new Error("กรุณาตั้งชื่อห้อง");
    error.status = 400;
    throw error;
  }
  const id = makeRoomId(store.rooms);
  const room = {
    id,
    name: roomName,
    hostToken: token(),
    accepting: true,
    songLimit: 3,
    playbackStarted: false,
    current: null,
    queue: [],
    guests: new Map(),
    notice: "",
    createdAt: now(),
    updatedAt: now(),
    lastActiveAt: now(),
  };
  store.rooms.set(id, room);
  return room;
}

export function getRoom(store, roomId) {
  const room = store.rooms.get(String(roomId || "").toUpperCase());
  if (!room) {
    const error = new Error("ไม่พบห้องนี้");
    error.status = 404;
    throw error;
  }
  return room;
}

export function requireHost(room, hostToken) {
  if (!hostToken || hostToken !== room.hostToken) {
    const error = new Error("ต้องใช้สิทธิ์เจ้าของห้อง");
    error.status = 403;
    throw error;
  }
}

export function joinRoom(room, nickname) {
  const name = cleanText(nickname, 24);
  if (!name) {
    const error = new Error("กรุณาใส่ชื่อเล่น");
    error.status = 400;
    throw error;
  }
  if (room.guests.size >= MAX_GUESTS) {
    const error = new Error("ห้องนี้มีผู้เข้าร่วมเต็มแล้ว");
    error.status = 409;
    throw error;
  }
  const guest = {
    id: randomUUID(),
    nickname: name,
    token: token(),
    joinedAt: now(),
  };
  room.guests.set(guest.id, guest);
  touch(room);
  return guest;
}

export function requireGuest(room, guestToken) {
  const guest = findGuestByToken(room, guestToken);
  if (!guest) {
    const error = new Error("กรุณาเข้าห้องก่อน");
    error.status = 401;
    throw error;
  }
  return guest;
}

function waitingCount(room, guestId) {
  return room.queue.filter((song) => song.requestedBy === guestId).length;
}

export function addSong(room, guest, meta) {
  if (!room.accepting) {
    const error = new Error("ห้องนี้หยุดรับเพลงชั่วคราว");
    error.status = 409;
    throw error;
  }
  if (room.queue.length >= MAX_QUEUE) {
    const error = new Error("คิวเต็มแล้ว");
    error.status = 409;
    throw error;
  }
  if (waitingCount(room, guest.id) >= room.songLimit) {
    const error = new Error(`จองได้สูงสุด ${room.songLimit} เพลงต่อคน`);
    error.status = 409;
    throw error;
  }
  const song = {
    id: randomUUID(),
    videoId: meta.videoId,
    title: meta.title,
    thumbnail: meta.thumbnail,
    author: meta.author || "",
    durationSec: Number(meta.durationSec) || 0,
    karaoke: Boolean(meta.karaoke),
    requestedBy: guest.id,
    nickname: guest.nickname,
    addedAt: now(),
  };
  room.queue.push(song);
  room.notice = "";
  if (room.playbackStarted && !room.current) {
    room.current = room.queue.shift() || null;
  }
  touch(room);
  return song;
}

function startNext(room) {
  room.current = room.queue.shift() || null;
}

export function startPlayback(room) {
  room.playbackStarted = true;
  if (!room.current) startNext(room);
  room.notice = "";
  touch(room);
  return room.current;
}

export function skipCurrent(room, reason) {
  if (!room.current && room.queue.length === 0) {
    const error = new Error("ยังไม่มีเพลงในคิว");
    error.status = 409;
    throw error;
  }
  const skipped = room.current;
  if (room.playbackStarted) startNext(room);
  else room.current = null;
  room.notice = reason || (skipped ? `ข้ามเพลง: ${skipped.title}` : "");
  touch(room);
  return skipped;
}

export function finishCurrent(room, songId) {
  if (!room.current) return null;
  if (songId && room.current.id !== songId) {
    const error = new Error("เพลงนี้ไม่ใช่เพลงที่กำลังเล่น");
    error.status = 409;
    throw error;
  }
  const finished = room.current;
  if (room.playbackStarted) startNext(room);
  else room.current = null;
  room.notice = "";
  touch(room);
  return finished;
}

export function markUnplayable(room, songId) {
  if (!room.current) return null;
  if (songId && room.current.id !== songId) {
    const error = new Error("เพลงนี้ไม่ใช่เพลงที่กำลังเล่น");
    error.status = 409;
    throw error;
  }
  const failed = room.current;
  if (room.playbackStarted) startNext(room);
  else room.current = null;
  room.notice = `เล่นเพลงนี้ไม่ได้ จึงข้ามให้: ${failed.title}`;
  touch(room);
  return failed;
}

export function updateSettings(room, { songLimit, accepting }) {
  if (songLimit !== undefined) {
    const limit = Number(songLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 5) {
      const error = new Error("จำกัดเพลงได้ตั้งแต่ 1 ถึง 5 เพลง");
      error.status = 400;
      throw error;
    }
    room.songLimit = limit;
  }
  if (accepting !== undefined) {
    room.accepting = Boolean(accepting);
  }
  touch(room);
}

export function moveSong(room, songId, direction) {
  const index = room.queue.findIndex((song) => song.id === songId);
  if (index < 0) {
    const error = new Error("ไม่พบเพลงนี้ในคิว");
    error.status = 404;
    throw error;
  }
  const target = direction === "up" ? index - 1 : direction === "down" ? index + 1 : -1;
  if (target < 0 || target >= room.queue.length) {
    const error = new Error("เลื่อนเพลงไปทิศทางนี้ไม่ได้");
    error.status = 400;
    throw error;
  }
  const [song] = room.queue.splice(index, 1);
  room.queue.splice(target, 0, song);
  touch(room);
}

export function removeSong(room, songId) {
  const index = room.queue.findIndex((song) => song.id === songId);
  if (index < 0) {
    const error = new Error("ไม่พบเพลงนี้ในคิว");
    error.status = 404;
    throw error;
  }
  const [removed] = room.queue.splice(index, 1);
  touch(room);
  return removed;
}

export function activeVideoIds(store) {
  const ids = new Set();
  for (const room of store.rooms.values()) {
    if (room.current?.videoId) ids.add(room.current.videoId);
    for (const song of room.queue) ids.add(song.videoId);
  }
  return ids;
}

export function roomsWithVideo(store, videoId) {
  return [...store.rooms.values()].filter(
    (room) => room.current?.videoId === videoId || room.queue.some((song) => song.videoId === videoId),
  );
}

export function pruneIdleRooms(store, maxIdleMs = ROOM_IDLE_MS) {
  const cutoff = now() - maxIdleMs;
  for (const [id, room] of store.rooms) {
    if (room.lastActiveAt < cutoff) store.rooms.delete(id);
  }
}

export function serializeStore(store) {
  return {
    rooms: [...store.rooms.values()].map((room) => ({
      ...room,
      guests: [...room.guests.values()],
    })),
  };
}

export function restoreStore(store, payload) {
  store.rooms.clear();
  if (!payload || !Array.isArray(payload.rooms)) return;
  for (const raw of payload.rooms) {
    if (!raw || typeof raw.id !== "string" || typeof raw.hostToken !== "string") continue;
    const guests = new Map();
    for (const guest of raw.guests || []) {
      if (guest && guest.id && guest.token) guests.set(guest.id, guest);
    }
    store.rooms.set(raw.id, {
      id: raw.id,
      name: raw.name || raw.id,
      hostToken: raw.hostToken,
      accepting: raw.accepting !== false,
      songLimit: Number.isInteger(raw.songLimit) ? raw.songLimit : 3,
      playbackStarted: Boolean(raw.playbackStarted),
      current: raw.current
        ? {
            ...raw.current,
            durationSec: Number(raw.current.durationSec) || 0,
            karaoke: Boolean(raw.current.karaoke),
          }
        : null,
      queue: Array.isArray(raw.queue)
        ? raw.queue.map((song) => ({
            ...song,
            durationSec: Number(song.durationSec) || 0,
            karaoke: Boolean(song.karaoke),
          }))
        : [],
      guests,
      notice: raw.notice || "",
      createdAt: raw.createdAt || now(),
      updatedAt: raw.updatedAt || now(),
      lastActiveAt: raw.lastActiveAt || now(),
    });
  }
}
