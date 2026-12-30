import { createLruCache } from "./cache.js";
import { config } from "./config.js";
import {
  cleanSearchQuery,
  isKaraokeTitle,
  isLongClip,
  karaokeQuery,
  queryTokens,
  isRelevantResult,
  splitRankedResults,
} from "./karaoke.js";
import { searchYoutube } from "./ytdlp.js";

const cache = createLruCache({ max: config.searchCacheMax, ttlMs: config.cacheTtlMs });

function mergeResults(groups) {
  const seen = new Set();
  const merged = [];
  for (const group of groups) {
    for (const item of group) {
      if (seen.has(item.videoId)) continue;
      seen.add(item.videoId);
      merged.push(item);
    }
  }
  return merged;
}

function matchedCount(results, query) {
  return results.filter((item) => isRelevantResult(item, query)).length;
}

export async function searchVideos(query) {
  const cleaned = cleanSearchQuery(query);
  const key = `k:${cleaned.toLowerCase()}`;
  const cached = cache.read(key);
  if (cached) return { ...cached, cached: true };

  const tokens = queryTokens(cleaned);
  const groups = [await searchYoutube(karaokeQuery(cleaned), 15)];
  let results = groups[0];
  if (matchedCount(results, cleaned) < 3 && tokens[0] && tokens[0] !== cleaned) {
    groups.push(await searchYoutube(karaokeQuery(tokens[0]), 12));
    results = mergeResults(groups);
  }

  const karaokeOnly = results.filter((item) => isKaraokeTitle(item.title, item.author));
  const ranked = splitRankedResults(karaokeOnly, cleaned, { karaoke: true });
  const decorate = (item) => ({
    ...item,
    karaoke: true,
    tooLong: isLongClip(item, config.maxDurationSec),
  });
  const visible = ranked.allResults.slice(0, 24).map(decorate);
  const payload = {
    query: cleaned,
    karaoke: true,
    results: visible,
    allResults: visible,
    hiddenCount: 0,
    cached: false,
    source: "yt-dlp",
  };
  cache.write(key, payload);
  return payload;
}

export function songQueryFromTitle(title) {
  return cleanSearchQuery(
    String(title || "")
      .replace(/\([^)]*\)|\[[^\]]*\]|【[^】]*】/g, " ")
      .replace(/karaoke|คาราโอเกะ|instrumental|official|lyrics?|เนื้อเพลง|audio|\bmv\b/gi, " "),
  );
}

export async function findCounterpart(video, want) {
  const karaoke = want === "karaoke";
  const queryBase = songQueryFromTitle(video.title);
  if (queryBase.length < 2) throw new Error("จับคู่เพลงจากชื่อคลิปไม่ได้");
  const query = karaoke ? karaokeQuery(queryBase) : queryBase;
  const results = await searchYoutube(query, 12);
  const coverRe = /cover|คัฟเวอร์|acoustic|อะคูสติก|live|แสดงสด|reaction|รีแอค/i;
  const filtered = results.filter((item) => {
    if (item.videoId === video.videoId) return false;
    if (coverRe.test(`${item.title || ""} ${item.author || ""}`)) return false;
    const itemKaraoke = isKaraokeTitle(item.title, item.author);
    return karaoke ? itemKaraoke : !itemKaraoke;
  });
  const ranked = splitRankedResults(filtered, queryBase, { karaoke });
  const duration = Number(video.durationSec) || 0;
  const close = ranked.results.filter((item) => {
    if (!duration || !item.durationSec) return true;
    return Math.abs(item.durationSec - duration) <= 25;
  });
  const pool = close.length ? close : ranked.results;
  const official = pool.find((item) => /official|\bmv\b|มิวสิควิดีโอ/i.test(item.title || ""));
  const pick = official || pool[0];
  if (!pick) {
    throw new Error(karaoke ? "ยังไม่พบคลิปคาราโอเกะที่จับคู่ได้" : "ยังไม่พบเพลงต้นฉบับที่จับคู่ได้");
  }
  return {
    videoId: pick.videoId,
    title: pick.title,
    author: pick.author,
    durationSec: pick.durationSec,
    thumbnail: pick.thumbnail,
    karaoke,
  };
}
