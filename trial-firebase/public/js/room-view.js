export function queueList(room) {
  const queue = room?.queue || {};
  return Object.entries(queue)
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

export function waitingCount(room, uid) {
  const songs = room?.guestSongs?.[uid] || {};
  return Object.keys(songs).length;
}

export function isGuestSlot(slot) {
  return /^[0-4]$/.test(String(slot || ""));
}

export function nextGuestSlot(room, uid) {
  const songs = room?.guestSongs?.[uid] || {};
  const limit = Number(room?.songLimit) || 3;
  for (let slot = 0; slot < limit; slot += 1) {
    if (!songs[String(slot)]) return String(slot);
  }
  return null;
}
