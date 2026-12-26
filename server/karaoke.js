const KARAOKE_RE =
  /karaoke|คาราโอเกะ|คาร์ราโอเกะ|instrumental|\binst\b|off[\s-]?vocal|minus[\s-]?one|no[\s-]?vocals?|backing[\s-]?track|ดนตรีล้วน|ไม่มีเสียงร้อง|ไม่มีนักร้อง/i;
const OFFICIAL_MV_RE = /official\s*(mv|video|music)|【\s*official|เนื้อเพลง|lyrics?\s*video/i;

export function isKaraokeTitle(title, author = "") {
  const name = String(title || "");
  if (KARAOKE_RE.test(name)) return true;
  if (OFFICIAL_MV_RE.test(name)) return false;
  return KARAOKE_RE.test(String(author || ""));
}

export function cleanSearchQuery(value) {
  if (typeof value !== "string") return "";
  return value.replace(/\s+/g, " ").trim().slice(0, 80);
}

export function karaokeQuery(query) {
  const cleaned = cleanSearchQuery(query);
  if (!cleaned) return "";
  if (KARAOKE_RE.test(cleaned)) return cleaned;
  const thai = /[\u0E00-\u0E7F]/.test(cleaned);
  return `${cleaned} ${thai ? "คาราโอเกะ" : "karaoke"}`;
}

const wordSegmenter = new Intl.Segmenter(["th", "en"], { granularity: "word" });

export function segmentWords(value) {
  return [...wordSegmenter.segment(String(value || "").toLowerCase())]
    .filter((part) => part.isWordLike)
    .map((part) => part.segment)
    .filter(Boolean);
}

export function queryTokens(query) {
  return cleanSearchQuery(query)
    .toLowerCase()
    .split(/[\s,./#!$%^&*;:{}=\-_`~()[\]【】「」『』|"'<>?]+/)
    .filter((token) => token.length >= 2);
}

function titleWords(title) {
  return new Set(segmentWords(title));
}

function isWordChar(char, token) {
  if (!char) return false;
  if (/[\u0E00-\u0E7F]/.test(token)) return /[\u0E00-\u0E7F]/.test(char);
  return /[a-z0-9]/i.test(char);
}

function tokenMatchesTitle(token, title) {
  const hay = String(title || "").toLowerCase();
  const needle = String(token || "").toLowerCase();
  if (!needle) return false;
  let from = 0;
  while (from <= hay.length - needle.length) {
    const index = hay.indexOf(needle, from);
    if (index < 0) return false;
    const before = hay[index - 1] || "";
    const after = hay[index + needle.length] || "";
    if (!isWordChar(before, needle) && !isWordChar(after, needle)) return true;
    from = index + 1;
  }
  return false;
}

const NEWS_RE =
  /ข่าว|news|สัมภาษณ์|fancam|ตกม้า|แฟชั่น|fashion|ละคร|ดารา|interview|reaction|ไฮไลต์|ไฮไลท์|เบื้องหลัง|vlog|tiktok/i;
const MIX_RE = /รวมเพลง|playlist|compilation|nonstop|เมดเล่ย์|medley|ยาวๆ|1\s*hour|ชั่วโมง|ทั้งอัลบั้ม/i;
const MUSIC_RE = /เพลง|mv|official|karaoke|คาราโอเกะ|lyrics|เนื้อเพลง|audio|cover|live|ost/i;

export function songTokens(query) {
  const tokens = queryTokens(query);
  if (!tokens.length) return [];
  const latinSong = tokens.every((token) => /^[a-z0-9]+$/i.test(token));
  if (latinSong) return tokens.filter((token) => token.length > 2);
  return [tokens[0]];
}

function songTitlePart(title) {
  const text = String(title || "");
  const parts = text.split(/\s[-–—|]\s/);
  if (parts.length < 2) return text;
  const left = parts[0].replace(/karaoke|คาราโอเกะ|instrumental/gi, "").trim();
  if (!left || /^(karaoke|คาราโอเกะ)$/i.test(parts[0].trim())) return text;
  return left;
}

export function titleHasSong(item, query) {
  const title = String(item.title || "");
  const tokens = songTokens(query);
  if (!tokens.length) return false;
  const latin = tokens.every((token) => /^[a-z0-9]+$/i.test(token));
  const target = latin ? title : songTitlePart(title);
  return tokens.every((token) => tokenMatchesTitle(token, target));
}

export function isLongClip(item, maxDurationSec = 12 * 60) {
  return Number(item.durationSec) > maxDurationSec;
}

export function relevanceScore(item, query) {
  const title = String(item.title || "").toLowerCase();
  const author = String(item.author || "").toLowerCase();
  const tokens = queryTokens(query);
  if (!tokens.length) return 0;
  let score = 0;
  let titleHits = 0;
  for (const token of tokens) {
    if (tokenMatchesTitle(token, item.title || "")) {
      titleHits += 1;
      score += 8;
    } else if (tokenMatchesTitle(token, item.author || "") || author.includes(token)) {
      score += 1;
    }
  }
  if (title.includes(cleanSearchQuery(query).toLowerCase())) score += 6;
  if (titleHits === tokens.length) score += 10;
  if (titleHasSong(item, query)) score += 14;
  else score -= 16;
  if (NEWS_RE.test(item.title || "") || NEWS_RE.test(item.author || "")) score -= 22;
  if (MIX_RE.test(item.title || "")) score -= 12;
  if (MUSIC_RE.test(item.title || "")) score += 3;
  const duration = Number(item.durationSec) || 0;
  if (duration > 12 * 60) score -= 28;
  else if (duration > 8 * 60) score -= 8;
  else if (duration > 0 && duration < 70) score -= 5;
  if (isKaraokeTitle(item.title, item.author)) score += 1;
  if (/official\s*karaoke|original\s*karaoke/i.test(item.title || "")) score += 12;
  return score;
}

export function rankResults(results, query, { karaoke = false } = {}) {
  let filtered = karaoke
    ? results.filter((item) => isKaraokeTitle(item.title, item.author))
    : results.slice();
  const matched = filtered.filter((item) => titleHasSong(item, query));
  if (karaoke && matched.length) filtered = matched;
  else if (!karaoke && matched.length >= 2) {
    filtered = matched.filter((item) => {
      const text = `${item.title || ""} ${item.author || ""}`;
      return !NEWS_RE.test(text) && !/fancam/i.test(text);
    });
    if (!filtered.length) filtered = matched;
  }
  return filtered
    .map((item, index) => ({ item, index, score: relevanceScore(item, query) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}

export function parseDurationText(text) {
  if (typeof text === "number" && Number.isFinite(text)) return Math.round(text);
  if (typeof text !== "string" || !text.trim()) return 0;
  const parts = text.trim().split(":").map((part) => Number(part));
  if (parts.some((part) => !Number.isFinite(part))) return 0;
  return parts.reduce((total, part) => total * 60 + part, 0);
}

export function formatDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0));
  const mins = Math.floor(total / 60);
  const secs = total % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function safeThumbnail(url, videoId) {
  const fallback = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "";
  if (typeof url !== "string" || !url) return fallback;
  try {
    const parsed = new URL(url);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (parsed.protocol === "https:" && (host === "i.ytimg.com" || host === "img.youtube.com")) {
      return parsed.toString();
    }
  } catch {
    // Fall through to the known YouTube thumbnail host.
  }
  return fallback;
}
