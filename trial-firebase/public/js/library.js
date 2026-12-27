const FAVORITES_KEY = "kuerong-trial:favorites";
const HISTORY_KEY = "kuerong-trial:history";
const QUEUES_KEY = "kuerong-trial:saved-queues";
const LYRICS_HIDDEN_KEY = "kuerong-trial:host-lyrics-hidden";
const MAX_HISTORY = 40;
const MAX_FAVORITES = 40;
const MAX_SAVED_QUEUES = 8;

function readList(key) {
  try {
    const raw = JSON.parse(localStorage.getItem(key) || "[]");
    return Array.isArray(raw) ? raw : [];
  } catch {
    return [];
  }
}

function writeList(key, value) {
  localStorage.setItem(key, JSON.stringify(value));
}

export function songRecord(song) {
  return {
    videoId: song.videoId,
    title: song.title || "วิดีโอ YouTube",
    author: song.author || "",
    thumbnail: song.thumbnail || "",
    durationSec: Number(song.durationSec) || 0,
    karaoke: song.karaoke !== false,
    savedAt: Date.now(),
  };
}

export function listFavorites() {
  return readList(FAVORITES_KEY);
}

export function isFavorite(videoId) {
  return listFavorites().some((song) => song.videoId === videoId);
}

export function toggleFavorite(song) {
  const current = listFavorites();
  const exists = current.some((item) => item.videoId === song.videoId);
  const next = exists
    ? current.filter((item) => item.videoId !== song.videoId)
    : [songRecord(song), ...current].slice(0, MAX_FAVORITES);
  writeList(FAVORITES_KEY, next);
  return !exists;
}

export function removeFavorite(videoId) {
  writeList(
    FAVORITES_KEY,
    listFavorites().filter((song) => song.videoId !== videoId),
  );
}

export function listHistory() {
  return readList(HISTORY_KEY);
}

export function rememberHistory(song) {
  const next = [songRecord(song), ...listHistory().filter((item) => item.videoId !== song.videoId)].slice(
    0,
    MAX_HISTORY,
  );
  writeList(HISTORY_KEY, next);
}

export function removeHistory(videoId) {
  writeList(
    HISTORY_KEY,
    listHistory().filter((song) => song.videoId !== videoId),
  );
}

export function listSavedQueues() {
  return readList(QUEUES_KEY);
}

export function saveQueueSnapshot(name, songs) {
  const entry = {
    id: `q${Date.now().toString(36)}`,
    name: String(name || "คิวที่บันทึก").slice(0, 40),
    savedAt: Date.now(),
    songs: (songs || []).map(songRecord),
  };
  writeList(QUEUES_KEY, [entry, ...listSavedQueues()].slice(0, MAX_SAVED_QUEUES));
  return entry;
}

export function removeSavedQueue(id) {
  writeList(
    QUEUES_KEY,
    listSavedQueues().filter((entry) => entry.id !== id),
  );
}

export function hostLyricsHidden() {
  return localStorage.getItem(LYRICS_HIDDEN_KEY) === "1";
}

export function setHostLyricsHidden(hidden) {
  localStorage.setItem(LYRICS_HIDDEN_KEY, hidden ? "1" : "0");
}

export function recommendationSeeds() {
  const seeds = [];
  const seen = new Set();
  for (const song of [...listFavorites(), ...listHistory()]) {
    const query = [song.title, song.author].filter(Boolean).join(" ").slice(0, 80);
    const key = query.toLowerCase();
    if (!query || seen.has(key)) continue;
    seen.add(key);
    seeds.push({ query, reason: "จากเพลงที่คุณบันทึกหรือเคยจอง" });
    if (seeds.length >= 2) break;
  }
  for (const query of ["ใจสั่งมา", "shape of you", "พิง"]) {
    if (seeds.length >= 3) break;
    if (seen.has(query)) continue;
    seen.add(query);
    seeds.push({ query, reason: "คำค้นคาราโอเกะตั้งต้น ไม่ใช่อันดับความนิยม" });
  }
  return seeds;
}
