import { USER_AGENT } from "./config.js";

const LRC_LINE = /\[(\d{1,2}):(\d{2})(?:\.(\d{1,3}))?\]/g;

export function parseLrc(lrc) {
  if (typeof lrc !== "string" || !lrc.trim()) return [];
  const lines = [];
  for (const raw of lrc.split(/\r?\n/)) {
    const text = raw.replace(LRC_LINE, "").trim();
    LRC_LINE.lastIndex = 0;
    let match;
    const stamps = [];
    while ((match = LRC_LINE.exec(raw))) {
      const min = Number(match[1]);
      const sec = Number(match[2]);
      const frac = match[3] ? Number(match[3].padEnd(3, "0")) : 0;
      stamps.push(min * 60 + sec + frac / 1000);
    }
    if (!stamps.length) continue;
    for (const time of stamps) {
      lines.push({ time, text });
    }
  }
  return lines.sort((a, b) => a.time - b.time);
}

export function cleanTrackTitle(title) {
  return String(title || "")
    .replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】|「[^」]*」|『[^』]*』/g, " ")
    .replace(/karaoke|คาราโอเกะ|official|video|lyrics|เนื้อเพลง|original|\bmv\b|\bhd\b|\b4k\b/gi, " ")
    .replace(/[-–|]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function splitTitleArtist(title) {
  const cleaned = cleanTrackTitle(title);
  const parts = String(title || "")
    .replace(/\[[^\]]*\]|\([^)]*\)|【[^】]*】|「[^」]*」|『[^』]*』/g, " ")
    .split(/\s+[-–|]\s+/)
    .map((part) => cleanTrackTitle(part))
    .filter(Boolean);
  if (parts.length >= 2) {
    return { track: parts[0], artist: parts[1], query: cleaned };
  }
  return { track: cleaned, artist: "", query: cleaned };
}

function usefulArtist(author) {
  const value = String(author || "").trim();
  if (!value) return "";
  if (/karaoke|official|vevo|topic|records|grammy|channel/i.test(value)) return "";
  return value;
}

function scoreHit(hit, duration, track, artist) {
  let score = 0;
  if (hit.syncedLyrics) score += 5;
  if (hit.plainLyrics) score += 1;
  const hitTrack = String(hit.trackName || "").toLowerCase();
  const hitArtist = String(hit.artistName || "").toLowerCase();
  if (track && hitTrack.includes(track.toLowerCase())) score += 4;
  if (artist && hitArtist.includes(artist.toLowerCase())) score += 2;
  if (duration && hit.duration) {
    const delta = Math.abs(Number(hit.duration) - duration);
    if (delta <= 2) score += 4;
    else if (delta <= 8) score += 2;
    else if (delta <= 20) score += 1;
    else score -= 1;
  }
  if (hit.instrumental) score -= 3;
  return score;
}

async function lrclib(pathname) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(`https://lrclib.net${pathname}`, {
      signal: controller.signal,
      headers: {
        Accept: "application/json",
        "User-Agent": USER_AGENT,
      },
    });
    if (response.status === 404) return null;
    if (!response.ok) return null;
    return await response.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

async function searchLyrics(query, artist) {
  const params = new URLSearchParams({ q: query });
  if (artist) params.set("artist_name", artist);
  const results = await lrclib(`/api/search?${params.toString()}`);
  return Array.isArray(results) ? results : [];
}

export async function fetchLyrics({ title, author, duration }) {
  const parsed = splitTitleArtist(title);
  const artist = parsed.artist || usefulArtist(author);
  if (!parsed.query) {
    return { status: "missing", synced: [], plain: "" };
  }

  let list = await searchLyrics(parsed.query, artist);
  if (!list.length && artist) list = await searchLyrics(parsed.query, "");
  if (!list.length && parsed.track && parsed.track !== parsed.query) {
    list = await searchLyrics(parsed.track, artist);
  }
  list.sort(
    (a, b) => scoreHit(b, duration, parsed.track, artist) - scoreHit(a, duration, parsed.track, artist),
  );
  const best = list[0];
  if (!best) {
    return { status: "missing", synced: [], plain: "" };
  }
  const synced = parseLrc(best.syncedLyrics || "");
  const plain = String(best.plainLyrics || "").trim();
  if (!synced.length && !plain) {
    return { status: "missing", synced: [], plain: "" };
  }
  return {
    status: "ready",
    synced,
    plain,
    trackName: best.trackName || "",
    artistName: best.artistName || "",
  };
}
