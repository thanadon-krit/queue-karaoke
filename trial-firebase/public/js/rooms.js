import {
  db,
  ref,
  get,
  set,
  update,
  remove,
  onValue,
  runTransaction,
  ensureAuth,
  currentUid,
} from "./firebase-app.js";
import {
  findSongSlot,
  isGuestSlot,
  nextGuestSlot,
  publicState,
  queueList,
  slotMap,
  staleGuestSlots,
  waitingCount,
} from "./room-view.js";

export { nextGuestSlot, publicState, queueList, waitingCount };

const ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const MAX_QUEUE = 80;
const MAX_GUESTS = 60;

function now() {
  return Date.now();
}

function cleanText(value, max) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, max);
}

function makeRoomId() {
  const bytes = new Uint8Array(6);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => ROOM_ALPHABET[byte % ROOM_ALPHABET.length]).join("");
}

function makeSongId() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

export async function createRoom(name, accessCode) {
  const user = await ensureAuth();
  const roomName = cleanText(name, 40);
  const code = cleanText(accessCode, 64);
  if (!roomName) throw new Error("กรุณาตั้งชื่อห้อง");
  if (!code) throw new Error("กรุณาใส่รหัสเจ้าของ");
  try {
    await set(ref(db, `ownerGate/${user.uid}`), code);
  } catch {
    throw new Error("รหัสเจ้าของไม่ถูกต้อง");
  }
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const id = makeRoomId();
    const roomRef = ref(db, `rooms/${id}`);
    const existing = await get(roomRef);
    if (existing.exists()) continue;
    const stamp = now();
    await set(roomRef, {
      name: roomName,
      hostUid: user.uid,
      accepting: true,
      songLimit: 3,
      playbackStarted: false,
      notice: "",
      createdAt: stamp,
      updatedAt: stamp,
    });
    return { id, hostUid: user.uid };
  }
  throw new Error("สร้างรหัสห้องไม่สำเร็จ");
}

export async function loadRoom(roomId) {
  const snap = await get(ref(db, `rooms/${roomId}`));
  if (!snap.exists()) throw new Error("ไม่พบห้องนี้");
  return publicState(roomId, snap.val());
}

export function watchRoom(roomId, onState, onError) {
  return onValue(
    ref(db, `rooms/${roomId}`),
    (snap) => {
      if (!snap.exists()) {
        onError?.(new Error("ไม่พบห้องนี้"));
        return;
      }
      onState(publicState(roomId, snap.val()));
    },
    (error) => onError?.(error),
  );
}

export async function joinRoom(roomId, nickname) {
  const user = await ensureAuth();
  const name = cleanText(nickname, 24);
  if (!name) throw new Error("กรุณาใส่ชื่อเล่น");
  const room = await loadRoom(roomId);
  if (room.guestCount >= MAX_GUESTS && !room.guests[user.uid]) {
    throw new Error("ห้องนี้มีผู้เข้าร่วมเต็มแล้ว");
  }
  const existing = room.guests[user.uid];
  if (!existing) {
    await set(ref(db, `rooms/${roomId}/guests/${user.uid}`), {
      nickname: name,
      joinedAt: now(),
    });
  }
  await update(ref(db, `rooms/${roomId}`), { updatedAt: now() });
  return { uid: user.uid, nickname: existing?.nickname || name };
}

export async function addSong(roomId, meta) {
  const user = await ensureAuth();
  const room = await loadRoom(roomId);
  const guest = room.guests[user.uid];
  if (!guest) throw new Error("กรุณาเข้าห้องก่อน");
  if (!room.accepting) throw new Error("ห้องนี้หยุดรับเพลงชั่วคราว");
  if (room.queue.length >= MAX_QUEUE) throw new Error("คิวเต็มแล้ว");
  if (!meta.karaoke) throw new Error("รับเฉพาะคลิปคาราโอเกะ");
  if ([room.current, ...room.queue].some((song) => song?.videoId === meta.videoId)) {
    throw new Error("เพลงนี้อยู่ในคิวแล้ว");
  }
  await clearOwnStaleSlots(roomId, room, user.uid);
  const fresh = await loadRoom(roomId);
  const slot = nextGuestSlot(fresh, user.uid);
  if (slot == null) {
    throw new Error(`จองได้สูงสุด ${fresh.songLimit} เพลงต่อคน`);
  }
  if (slotMap(fresh.guestSongs?.[user.uid])[slot]) {
    await set(ref(db, `rooms/${roomId}/guestSongs/${user.uid}/${slot}`), null);
  }
  const songId = makeSongId();
  const song = {
    id: songId,
    videoId: meta.videoId,
    title: meta.title,
    thumbnail: meta.thumbnail || "",
    author: meta.author || "",
    durationSec: Number(meta.durationSec) || 0,
    karaoke: Boolean(meta.karaoke),
    requestedBy: user.uid,
    nickname: guest.nickname,
    addedAt: now(),
    order: now(),
    slot,
  };
  await set(ref(db, `rooms/${roomId}/guestSongs/${user.uid}/${slot}`), songId);
  await set(ref(db, `rooms/${roomId}/queue/${songId}`), song);
  await update(ref(db, `rooms/${roomId}`), { updatedAt: now() });
  return song;
}

async function requireHost(roomId) {
  const user = await ensureAuth();
  const room = await loadRoom(roomId);
  if (room.hostUid !== user.uid) throw new Error("ต้องใช้สิทธิ์เจ้าของห้อง");
  return room;
}

function orderedQueue(room) {
  return queueList(room);
}

function releaseSongSlot(room, song) {
  if (!song?.requestedBy || !song?.id || !room?.guestSongs?.[song.requestedBy]) return;
  const slots = slotMap(room.guestSongs[song.requestedBy]);
  const slot = isGuestSlot(song.slot) ? String(song.slot) : findSongSlot(room, song.requestedBy, song.id);
  if (slot != null) delete slots[slot];
  for (const [key, songId] of Object.entries(slots)) {
    if (songId === song.id) delete slots[key];
  }
  const guestSongs = { ...room.guestSongs };
  if (Object.keys(slots).length) guestSongs[song.requestedBy] = slots;
  else delete guestSongs[song.requestedBy];
  room.guestSongs = Object.keys(guestSongs).length ? guestSongs : null;
}

function applyNextSong(room) {
  const outgoing = room.current || null;
  const next = orderedQueue(room)[0] || null;
  if (outgoing) releaseSongSlot(room, outgoing);
  if (next) {
    const queue = { ...(room.queue || {}) };
    delete queue[next.id];
    room.queue = Object.keys(queue).length ? queue : null;
    releaseSongSlot(room, next);
    room.current = next;
  } else {
    room.current = null;
  }
  room.updatedAt = now();
  return next;
}

async function clearOwnStaleSlots(roomId, room, uid) {
  const stale = staleGuestSlots(room).filter((item) => item.uid === uid);
  if (!stale.length) return;
  const updates = { updatedAt: now() };
  for (const item of stale) {
    updates[`guestSongs/${uid}/${item.slot}`] = null;
  }
  await update(ref(db, `rooms/${roomId}`), updates);
}

export async function pruneStaleSlots(roomId) {
  const room = await requireHost(roomId);
  const stale = staleGuestSlots(room);
  if (!stale.length) return;
  const updates = { updatedAt: now() };
  for (const item of stale) {
    updates[`guestSongs/${item.uid}/${item.slot}`] = null;
  }
  await update(ref(db, `rooms/${roomId}`), updates);
}

async function takeNext(roomId, { onlyIfIdle = false, expectedSongId = "" } = {}) {
  await requireHost(roomId);
  const result = await runTransaction(ref(db, `rooms/${roomId}`), (room) => {
    if (!room) return room;
    if (onlyIfIdle && room.current) return room;
    if (expectedSongId && room.current?.id !== expectedSongId) return room;
    applyNextSong(room);
    return room;
  });
  return result.snapshot.val()?.current || null;
}

export async function startPlayback(roomId) {
  await requireHost(roomId);
  await update(ref(db, `rooms/${roomId}`), {
    playbackStarted: true,
    notice: "",
    updatedAt: now(),
  });
  await takeNext(roomId, { onlyIfIdle: true });
}

export async function promoteIfIdle(roomId) {
  const room = await requireHost(roomId);
  if (room.playbackStarted && !room.current && room.queue.length) {
    await takeNext(roomId, { onlyIfIdle: true });
  }
}

export async function skipCurrent(roomId, reason) {
  const room = await requireHost(roomId);
  if (!room.current && room.queue.length === 0) throw new Error("ยังไม่มีเพลงในคิว");
  const skipped = room.current;
  if (room.playbackStarted) await takeNext(roomId);
  else {
    await update(ref(db, `rooms/${roomId}`), { current: null, updatedAt: now() });
  }
  if (skipped) await releaseSongSlotInDb(roomId, skipped);
  await update(ref(db, `rooms/${roomId}`), {
    notice: reason || (skipped ? `ข้ามเพลง: ${skipped.title}` : ""),
    updatedAt: now(),
  });
}

export async function finishCurrent(roomId, songId) {
  const room = await requireHost(roomId);
  if (!room.current) return;
  if (songId && room.current.id !== songId) throw new Error("เพลงนี้ไม่ใช่เพลงที่กำลังเล่น");
  const finished = room.current;
  if (room.playbackStarted) await takeNext(roomId, { expectedSongId: songId || room.current.id });
  else await update(ref(db, `rooms/${roomId}`), { current: null, updatedAt: now() });
  if (finished) await releaseSongSlotInDb(roomId, finished);
  await update(ref(db, `rooms/${roomId}`), { notice: "", updatedAt: now() });
}

async function releaseSongSlotInDb(roomId, song) {
  if (!song?.requestedBy || !song?.id) return;
  const room = await loadRoom(roomId);
  const slot = isGuestSlot(song.slot) ? String(song.slot) : findSongSlot(room, song.requestedBy, song.id);
  const mapped = slotMap(room.guestSongs?.[song.requestedBy]);
  const updates = { updatedAt: now() };
  if (slot != null && mapped[slot] === song.id) {
    updates[`guestSongs/${song.requestedBy}/${slot}`] = null;
  }
  for (const [key, songId] of Object.entries(mapped)) {
    if (songId === song.id) updates[`guestSongs/${song.requestedBy}/${key}`] = null;
  }
  if (Object.keys(updates).length > 1) {
    await update(ref(db, `rooms/${roomId}`), updates);
  }
}

export async function updateSettings(roomId, { songLimit, accepting }) {
  await requireHost(roomId);
  const updates = { updatedAt: now() };
  if (songLimit !== undefined) {
    const limit = Number(songLimit);
    if (!Number.isInteger(limit) || limit < 1 || limit > 5) {
      throw new Error("จำกัดเพลงได้ตั้งแต่ 1 ถึง 5 เพลง");
    }
    updates.songLimit = limit;
  }
  if (accepting !== undefined) updates.accepting = Boolean(accepting);
  await update(ref(db, `rooms/${roomId}`), updates);
}

export async function moveSong(roomId, songId, direction) {
  const room = await requireHost(roomId);
  const index = room.queue.findIndex((song) => song.id === songId);
  if (index < 0) throw new Error("ไม่พบเพลงนี้ในคิว");
  const target = direction === "up" ? index - 1 : direction === "down" ? index + 1 : -1;
  if (target < 0 || target >= room.queue.length) throw new Error("เลื่อนเพลงไปทิศทางนี้ไม่ได้");
  const current = room.queue[index];
  const swap = room.queue[target];
  await update(ref(db, `rooms/${roomId}`), {
    [`queue/${current.id}/order`]: swap.order,
    [`queue/${swap.id}/order`]: current.order,
    updatedAt: now(),
  });
}

function songRemovalUpdates(room, song) {
  const updates = {
    [`queue/${song.id}`]: null,
    updatedAt: now(),
  };
  const slot = isGuestSlot(song.slot) ? String(song.slot) : findSongSlot(room, song.requestedBy, song.id);
  const mapped = slotMap(room.guestSongs?.[song.requestedBy]);
  if (slot != null) updates[`guestSongs/${song.requestedBy}/${slot}`] = null;
  for (const [key, songId] of Object.entries(mapped)) {
    if (songId === song.id) updates[`guestSongs/${song.requestedBy}/${key}`] = null;
  }
  return updates;
}

export async function removeSong(roomId, songId) {
  const room = await requireHost(roomId);
  const song = room.queue.find((item) => item.id === songId);
  if (!song) throw new Error("ไม่พบเพลงนี้ในคิว");
  await update(ref(db, `rooms/${roomId}`), songRemovalUpdates(room, song));
}

export async function removeOwnSong(roomId, songId) {
  const user = await ensureAuth();
  const room = await loadRoom(roomId);
  const song = room.queue.find((item) => item.id === songId);
  if (!song) throw new Error("ไม่พบเพลงนี้ในคิว");
  if (song.requestedBy !== user.uid) throw new Error("ลบได้เฉพาะเพลงที่คุณจอง");
  await update(ref(db, `rooms/${roomId}`), songRemovalUpdates(room, song));
}

export async function setNotice(roomId, notice) {
  await requireHost(roomId);
  await update(ref(db, `rooms/${roomId}`), { notice: notice || "", updatedAt: now() });
}

export async function publishPlayback(roomId, playback) {
  await requireHost(roomId);
  await set(ref(db, `rooms/${roomId}/playback`), {
    songId: playback.songId,
    currentTime: Number(playback.currentTime) || 0,
    playing: Boolean(playback.playing),
    updatedAt: now(),
  });
}

export async function closeRoom(roomId) {
  await requireHost(roomId);
  await remove(ref(db, `rooms/${roomId}`));
}

export async function restoreQueue(roomId, songs) {
  const user = await ensureAuth();
  let room = await requireHost(roomId);
  if (!room.guests[user.uid]) {
    await joinRoom(roomId, "เจ้าของห้อง");
    room = await loadRoom(roomId);
  }
  const guest = room.guests[user.uid];
  const restored = [];
  const skipped = [];
  for (const song of songs || []) {
    room = await loadRoom(roomId);
    if (!song?.videoId || song.karaoke === false) {
      skipped.push({ title: song?.title || "เพลง", reason: "ไม่ใช่คาราโอเกะ" });
      continue;
    }
    if ([room.current, ...room.queue].some((item) => item?.videoId === song.videoId)) {
      skipped.push({ title: song.title, reason: "มีในคิวแล้ว" });
      continue;
    }
    if (room.queue.length >= MAX_QUEUE) {
      skipped.push({ title: song.title, reason: "คิวเต็มแล้ว" });
      continue;
    }
    const songId = makeSongId();
    const payload = {
      id: songId,
      videoId: song.videoId,
      title: song.title,
      thumbnail: song.thumbnail || "",
      author: song.author || "",
      durationSec: Number(song.durationSec) || 0,
      karaoke: true,
      requestedBy: user.uid,
      nickname: guest.nickname,
      addedAt: now(),
      order: now() + restored.length,
      slot: "restored",
    };
    await set(ref(db, `rooms/${roomId}/queue/${songId}`), payload);
    restored.push(payload);
  }
  await update(ref(db, `rooms/${roomId}`), { updatedAt: now() });
  return { restored, skipped };
}

export { currentUid, ensureAuth, runTransaction, remove };
