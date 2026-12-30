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

const STARTER_QUERIES = ["ใจสั่งมา", "พิง", "shape of you", "รักแท้", "adele hello", "ลาก่อน"];
const BLOCKED_RECOMMEND_RE =
  /คอร์ด|chord|tutorial|สอนเล่น|สอนกีตาร์|คีย์\s*(?:[A-G]|ผู้หญิง|ผู้ชาย|หญิง|ชาย)|acoustic version|กีตาร์โปร่ง|official\s*mv/i;
const VOCAL_HINT_RE = /มีเสียงร้อง|ร้องโดย|vocal version|guide vocal/i;

export function songKey(title) {
  return String(title || "")
    .toLowerCase()
    .replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】|「[^」]*」|『[^』]*』/g, " ")
    .replace(/karaoke|คาราโอเกะ|คาร์ราโอเกะ|instrumental|lyrics?|เนื้อเพลง|official|original|version|audio|\bmv\b|\bhd\b|\b4k\b/gi, " ")
    .replace(/คอร์ด|chord|tutorial|acoustic|ผู้ชาย|ผู้หญิง|คีย์\s*\S+/gi, " ")
    .replace(/[-–|/#]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function sameSong(left, right) {
  const a = songKey(left).split(" ").filter(Boolean);
  const b = songKey(right).split(" ").filter(Boolean);
  if (!a.length || !b.length) return false;
  const latin = [...a, ...b].every((token) => /^[a-z0-9]+$/i.test(token));
  if (latin) {
    const count = Math.min(2, a.length, b.length);
    return a.slice(0, count).join(" ") === b.slice(0, count).join(" ");
  }
  if (a[0] === b[0] && a[0].length >= 3) return true;
  const thaiLeft = songKey(left).match(/[\u0E00-\u0E7F]{5,}/g) || [];
  const thaiRight = new Set(songKey(right).match(/[\u0E00-\u0E7F]{5,}/g) || []);
  return thaiLeft.some((token) => thaiRight.has(token));
}

export function isRecommendableKaraoke(item) {
  const title = String(item?.title || "");
  const author = String(item?.author || "");
  if (!item?.videoId || !title) return false;
  if (item.karaoke === false) return false;
  if (!/karaoke|คาราโอเกะ|คาร์ราโอเกะ|instrumental|off[\s-]?vocal|ดนตรีล้วน/i.test(`${title} ${author}`)) {
    return false;
  }
  if (BLOCKED_RECOMMEND_RE.test(title) || VOCAL_HINT_RE.test(title)) return false;
  return true;
}

export function hasPersonalLibrary() {
  return listFavorites().length > 0 || listHistory().length > 0;
}

export function recommendationNote() {
  return hasPersonalLibrary()
    ? "แนะนำจากเพลงโปรดและประวัติในเครื่องนี้ แล้วเติมด้วยคำค้นคาราโอเกะตั้งต้น ไม่ใช่อันดับความนิยม"
    : "ยังไม่มีประวัติ จึงใช้คำค้นคาราโอเกะตั้งต้น ไม่ใช่อันดับความนิยม";
}

export function libraryAddLabel(videoId, queued) {
  if (queued) return "เพิ่มแล้ว";
  return listHistory().some((song) => song.videoId === videoId) ? "เพิ่มอีกครั้ง" : "เพิ่ม";
}

export function recommendationSeeds({ blockedTitles = [] } = {}) {
  const seeds = [];
  const seen = new Set();
  const blocked = blockedTitles.filter(Boolean);

  function add(query, reason) {
    const key = query.toLowerCase();
    if (!query || seen.has(key) || blocked.some((title) => sameSong(title, query))) return;
    seen.add(key);
    seeds.push({ query, reason });
  }

  for (const song of [...listFavorites(), ...listHistory()]) {
    const artist = String(song.author || "")
      .replace(/karaoke|คาราโอเกะ|official|topic|channel/gi, " ")
      .trim();
    if (artist && artist.length >= 3) add(`${artist} คาราโอเกะ`, "จากศิลปินในเพลงที่คุณบันทึกหรือเคยจอง");
    if (seeds.length >= 2) break;
  }
  for (const query of STARTER_QUERIES) {
    if (seeds.length >= 6) break;
    add(query, "คำค้นคาราโอเกะตั้งต้น ไม่ใช่อันดับความนิยม");
  }
  return seeds;
}

export function pickRecommendations(results, { blockedTitles = [], blockedVideoIds = [], limit = 6 } = {}) {
  const picked = [];
  const seenVideos = new Set(blockedVideoIds);
  const seenSongs = blockedTitles.filter(Boolean);
  for (const item of results || []) {
    if (!isRecommendableKaraoke(item) || seenVideos.has(item.videoId)) continue;
    if (seenSongs.some((title) => sameSong(title, item.title))) continue;
    seenVideos.add(item.videoId);
    seenSongs.push(item.title);
    picked.push(item);
    if (picked.length >= limit) break;
  }
  return picked;
}
