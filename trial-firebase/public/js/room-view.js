export function queueList(room) {
  const queue = room?.queue || {};
  const entries = Array.isArray(queue)
    ? queue.filter(Boolean).map((song) => [song.id, song])
    : Object.entries(queue);
  return entries
    .map(([id, song]) => ({ id, ...song }))
    .sort((a, b) => (a.order || 0) - (b.order || 0) || (a.addedAt || 0) - (b.addedAt || 0));
}

export function publicState(roomId, room) {
  if (!room) return null;
  return {
    id: roomId,
    name: room.name,
    hostUid: room.hostUid,
    accepting: room.accepting !== false,
    songLimit: Number(room.songLimit) || 3,
    playbackStarted: Boolean(room.playbackStarted),
    current: room.current || null,
    playback: room.playback || null,
    queue: queueList(room),
    notice: room.notice || "",
    guestCount: room.guests ? Object.keys(room.guests).length : 0,
    guests: room.guests || {},
    guestSongs: room.guestSongs || {},
    updatedAt: room.updatedAt || 0,
  };
}

export function slotMap(songs) {
  const map = {};
  if (!songs) return map;
  if (Array.isArray(songs)) {
    songs.forEach((songId, index) => {
      if (songId) map[String(index)] = songId;
    });
    return map;
  }
  for (const [slot, songId] of Object.entries(songs)) {
    if (songId) map[String(slot)] = songId;
  }
  return map;
}

export function activeSongIds(room) {
  const ids = new Set();
  if (room?.current?.id) ids.add(room.current.id);
  for (const song of queueList(room)) {
    if (song?.id) ids.add(song.id);
  }
  return ids;
}

export function waitingCount(room, uid) {
  const songs = slotMap(room?.guestSongs?.[uid]);
  const active = activeSongIds(room);
  return Object.values(songs).filter((songId) => active.has(songId)).length;
}

export function isGuestSlot(slot) {
  if (slot === 0 || slot === "0") return true;
  return /^[1-4]$/.test(String(slot ?? ""));
}

export function findSongSlot(room, uid, songId) {
  const songs = slotMap(room?.guestSongs?.[uid]);
  return Object.keys(songs).find((slot) => songs[slot] === songId) || null;
}

export function staleGuestSlots(room) {
  const active = activeSongIds(room);
  const stale = [];
  const guests = room?.guestSongs || {};
  for (const uid of Object.keys(guests)) {
    const songs = slotMap(guests[uid]);
    for (const [slot, songId] of Object.entries(songs)) {
      if (!active.has(songId)) stale.push({ uid, slot, songId });
    }
  }
  return stale;
}

export function nextGuestSlot(room, uid) {
  const songs = slotMap(room?.guestSongs?.[uid]);
  const active = activeSongIds(room);
  const limit = Number(room?.songLimit) || 3;
  for (let slot = 0; slot < limit; slot += 1) {
    const songId = songs[String(slot)];
    if (!songId || !active.has(songId)) return String(slot);
  }
  return null;
}
