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

const ATTACHED_SUFFIX_RE = /^(?:คาราโอเกะ|karaoke|เนื้อเพลง|lyrics?)/i;

function tokenMatchesTitle(token, title) {
  const hay = String(title || "").toLowerCase();
  const needle = String(token || "").toLowerCase();
  if (!needle) return false;
  let from = 0;
  while (from <= hay.length - needle.length) {
    const index = hay.indexOf(needle, from);
    if (index < 0) return false;
    const before = hay[index - 1] || "";
    const rest = hay.slice(index + needle.length);
    const after = rest[0] || "";
    const attachedSuffix = ATTACHED_SUFFIX_RE.test(rest);
    if (!isWordChar(before, needle) && (!isWordChar(after, needle) || attachedSuffix)) return true;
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

function cleanedSongSegment(segment) {
  return String(segment || "")
    .split("//")[0]
    .replace(/\([^)]*\)|\[[^\]]*\]|【[^】]*】|「[^」]*」|『[^』]*』/g, " ")
    .replace(/karaoke|คาราโอเกะ|official|cover|lyrics?|เนื้อเพลง|instrumental|audio|\bmv\b/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function reversedTitleHasSong(title, tokens) {
  const parts = String(title || "").split(/\s[-–—|]\s/);
  if (parts.length < 2) return false;
  return parts.slice(1).some((part) => {
    const cleaned = cleanedSongSegment(part);
    const words = cleaned.split(/\s+/).filter(Boolean);
    return words.length === tokens.length && tokens.every((token, index) => tokenMatchesTitle(token, words[index] || ""));
  });
}

export function titleHasSong(item, query) {
  const title = String(item.title || "");
  const tokens = songTokens(query);
  if (!tokens.length) return false;
  const latin = tokens.every((token) => /^[a-z0-9]+$/i.test(token));
  const target = latin ? title : songTitlePart(title);
  if (tokens.every((token) => tokenMatchesTitle(token, target))) return true;
  return !latin && reversedTitleHasSong(title, tokens);
}

const ALIAS_STOP = new Set([
  "karaoke", "official", "original", "version", "lyrics", "audio", "cover", "live", "video", "music", "piano",
  "grammy", "records", "gmmtv", "genie", "record", "channel", "studio",
]);

const KNOWN_ALIASES = new Map([
  ["ปาล์มมี่", ["palmy"]],
  ["palmy", ["ปาล์มมี่"]],
]);

export function aliasTokens(results, query) {
  const tokens = queryTokens(query);
  const known = tokens.flatMap((token) => KNOWN_ALIASES.get(token) || []);
  if (!tokens.length || tokens.every((token) => /^[a-z0-9]+$/i.test(token))) return known;
  const matched = results.filter((item) =>
    tokens.every((token) => tokenMatchesTitle(token, item.title || "") || tokenMatchesTitle(token, item.author || "")),
  );
  const matchedWords = new Set();
  for (const item of matched) {
    for (const word of segmentWords(`${item.title || ""} ${item.author || ""}`)) {
      if (/^[a-z]{4,}$/.test(word) && !ALIAS_STOP.has(word)) matchedWords.add(word);
    }
  }
  const counts = new Map();
  for (const item of results) {
    const words = new Set(
      segmentWords(`${item.title || ""} ${item.author || ""}`).filter((word) => matchedWords.has(word)),
    );
    for (const word of words) counts.set(word, (counts.get(word) || 0) + 1);
  }
  const aliases = [...counts.entries()].filter(([, count]) => count >= 2).map(([word]) => word);
  if (aliases.length) return [...new Set([...known, ...aliases])];
  const poolCounts = new Map();
  for (const item of results) {
    const words = new Set(
      segmentWords(`${item.title || ""} ${item.author || ""}`).filter((word) => /^[a-z]{4,}$/.test(word) && !ALIAS_STOP.has(word)),
    );
    for (const word of words) poolCounts.set(word, (poolCounts.get(word) || 0) + 1);
  }
  return [...new Set([...known, ...[...poolCounts.entries()].filter(([, count]) => count >= 3).map(([word]) => word)])];
}

export function queryCoverage(item, query, aliases = []) {
  const tokens = queryTokens(query);
  const hits = tokens.filter(
    (token) => tokenMatchesTitle(token, item.title || "") || tokenMatchesTitle(token, item.author || ""),
  ).length;
  const aliasHits = aliases.filter(
    (token) => tokenMatchesTitle(token, item.title || "") || tokenMatchesTitle(token, item.author || ""),
  ).length;
  return { hits, total: tokens.length, aliasHits };
}

export function isRelevantResult(item, query, aliases = []) {
  const coverage = queryCoverage(item, query, aliases);
  return titleHasSong(item, query) || coverage.hits > 0 || coverage.aliasHits > 0;
}

export function isLongClip(item, maxDurationSec = 12 * 60) {
  return Number(item.durationSec) > maxDurationSec;
}

export function relevanceScore(item, query, aliases = []) {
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
  const coverage = queryCoverage(item, query, aliases);
  if (title.includes(cleanSearchQuery(query).toLowerCase())) score += 6;
  if (coverage.total && coverage.hits === coverage.total) score += 16;
  else if (coverage.aliasHits >= 2) score += 14;
  else if (coverage.aliasHits === 1) score += 6;
  else if (titleHits === tokens.length) score += 10;
  if (titleHasSong(item, query)) score += 18;
  else if (coverage.hits === 0 && coverage.aliasHits === 0) score -= 40;
  if (isNewsResult(item)) score -= 36;
  if (MIX_RE.test(item.title || "")) score -= 12;
  if (MUSIC_RE.test(item.title || "")) score += 3;
  const duration = Number(item.durationSec) || 0;
  if (duration > 12 * 60) score -= 28;
  else if (duration > 8 * 60) score -= 8;
  else if (duration > 0 && duration < 70) score -= 5;
  if (isKaraokeTitle(item.title, item.author)) score += 1;
  if (/official\s*karaoke|original\s*karaoke/i.test(item.title || "")) score += 12;
  if (isKaraokeTitle(item.title, item.author) && /lyrics?|เนื้อเพลง|with\s*lyrics/i.test(item.title || "")) {
    score += 10;
  }
  return score;
}

function rankedPool(results, query, karaoke) {
  const pool = karaoke ? results.filter((item) => isKaraokeTitle(item.title, item.author)) : results.slice();
  const aliases = aliasTokens(pool, query);
  return pool
    .map((item, index) => ({ item, index, score: relevanceScore(item, query, aliases) }))
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .map((entry) => entry.item);
}

export function rankResults(results, query, { karaoke = false } = {}) {
  return rankedPool(results, query, karaoke);
}

const SOUNDTRACK_RE = /เพลงจากละคร|เพลงประกอบ|เพลงละคร|\bost\b|soundtrack/i;

function isNewsResult(item) {
  const text = `${item.title || ""} ${item.author || ""}`;
  if (SOUNDTRACK_RE.test(text)) {
    return /ข่าว|news|สัมภาษณ์|fancam|ตกม้า|แฟชั่น|fashion|interview|tiktok/i.test(text);
  }
  return NEWS_RE.test(text) || /fancam/i.test(text);
}

function channelMatchesQuery(item, query) {
  const aliases = queryTokens(query).flatMap((token) => KNOWN_ALIASES.get(token) || []);
  const coverage = queryCoverage({ title: "", author: item.author || "" }, query, aliases);
  const aliasNeed = Math.min(2, aliases.length);
  return coverage.total > 0 && (coverage.hits === coverage.total || (aliasNeed > 0 && coverage.aliasHits >= aliasNeed));
}

function artistMatch(item, query, aliases) {
  const coverage = queryCoverage(item, query, aliases);
  const aliasNeed = Math.min(2, aliases.length);
  return coverage.total > 0 && (coverage.hits === coverage.total || (aliasNeed > 0 && coverage.aliasHits >= aliasNeed));
}

export function splitRankedResults(results, query, { karaoke = false } = {}) {
  const allResults = rankResults(results, query, { karaoke });
  const aliases = aliasTokens(allResults, query);
  const songMatches = allResults.filter((item) => titleHasSong(item, query));
  const artistMatches = allResults.filter((item) => artistMatch(item, query, aliases));
  const channelMatches = allResults.filter((item) => channelMatchesQuery(item, query) && !isNewsResult(item));
  const artistSearch =
    artistMatches.length >= 3 &&
    artistMatches.length > songMatches.length &&
    (songMatches.length < 3 || artistMatches.length >= songMatches.length + 3);
  let preferred = [];
  if (artistSearch) preferred = artistMatches;
  else if (karaoke && songMatches.length) preferred = songMatches;
  else if (!karaoke && songMatches.length >= 2) {
    const music = songMatches.filter((item) => !isNewsResult(item));
    preferred = music.length ? music : songMatches;
  } else if (songMatches.length) preferred = songMatches;
  const knownAliases = queryTokens(query).flatMap((token) => KNOWN_ALIASES.get(token) || []);
  const aliasMatches = knownAliases.length
    ? allResults.filter((item) => queryCoverage(item, query, knownAliases).aliasHits > 0 && !isNewsResult(item))
    : [];
  const extra = channelMatches.concat(aliasMatches);
  if (extra.length) {
    const seen = new Set(preferred.map((item) => item.videoId || item.title));
    preferred = preferred.concat(extra.filter((item) => !seen.has(item.videoId || item.title)));
    seen.clear();
    preferred = preferred.filter((item) => {
      const key = item.videoId || item.title;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }
  const visible = preferred.length ? preferred : allResults;
  return {
    results: visible,
    allResults,
    hiddenCount: Math.max(0, allResults.length - visible.length),
  };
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
