import {
  cleanSearchQuery,
  isKaraokeTitle,
  isLongClip,
  karaokeQuery,
  queryTokens,
  isRelevantResult,
  splitRankedResults,
} from "./karaoke.js";
import { searchInnertube, searchYoutubeDataApi } from "./innertube.js";

const MAX_DURATION_SEC = 12 * 60;
const CACHE_TTL_MS = 10 * 60 * 1000;
const CACHE_MAX = 80;
const cache = new Map();

function cacheKey(query, karaoke) {
  return `${karaoke ? "k" : "a"}:${cleanSearchQuery(query).toLowerCase()}`;
}

function readCache(key) {
  const hit = cache.get(key);
  if (!hit) return null;
  if (Date.now() - hit.at > CACHE_TTL_MS) {
    cache.delete(key);
    return null;
  }
  return hit.value;
}

function writeCache(key, value) {
  cache.set(key, { at: Date.now(), value });
  if (cache.size > CACHE_MAX) {
    const oldest = cache.keys().next().value;
    cache.delete(oldest);
  }
}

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

async function searchOnce(query) {
  try {
    const results = await searchInnertube(query);
    if (results.length) return results;
  } catch (error) {
    console.error("ค้นหาด้วย InnerTube ไม่สำเร็จ", error.message);
  }
  const apiKey = process.env.YOUTUBE_API_KEY || "";
  if (apiKey) {
    return searchYoutubeDataApi(query, apiKey);
  }
  return [];
}

export async function searchVideos(query, { karaoke = false } = {}) {
  const cleaned = cleanSearchQuery(query);
  const key = cacheKey(cleaned, karaoke);
  const cached = readCache(key);
  if (cached) return { ...cached, cached: true };

  const finalQuery = karaoke ? karaokeQuery(cleaned) : cleaned;
  const tokens = queryTokens(cleaned);
  const groups = [await searchOnce(finalQuery)];
  let results = groups[0];

  if (karaoke && matchedCount(results, cleaned) < 3) {
    if (tokens[0] && tokens[0] !== cleaned) {
      groups.push(await searchOnce(karaokeQuery(tokens[0])));
    }
    results = mergeResults(groups);
  } else if (!karaoke && tokens.length > 1 && matchedCount(results, cleaned) < 3) {
    groups.push(await searchOnce(tokens[0]));
    results = mergeResults(groups);
  }

  const ranked = splitRankedResults(results, cleaned, { karaoke });
  const decorate = (item) => ({
    ...item,
    karaoke: isKaraokeTitle(item.title, item.author),
    tooLong: isLongClip(item, MAX_DURATION_SEC),
  });
  const payload = {
    query: cleaned,
    karaoke,
    results: ranked.results.slice(0, 18).map(decorate),
    allResults: ranked.allResults.slice(0, 24).map(decorate),
    hiddenCount: Math.max(0, ranked.allResults.length - Math.min(ranked.results.length, 18)),
    cached: false,
  };
  writeCache(key, payload);
  return payload;
}

export async function fetchVideoDuration(videoId) {
  try {
    const results = await searchInnertube(videoId, { limit: 5 });
    const hit = results.find((item) => item.videoId === videoId);
    if (hit?.durationSec) return hit.durationSec;
  } catch {
    // Duration stays unknown if lookup fails.
  }
  return 0;
}

export function clearSearchCache() {
  cache.clear();
}
