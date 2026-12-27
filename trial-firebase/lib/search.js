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

function cacheKey(query) {
  return `k:${cleanSearchQuery(query).toLowerCase()}`;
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

export async function searchVideos(query) {
  const cleaned = cleanSearchQuery(query);
  const key = cacheKey(cleaned);
  const cached = readCache(key);
  if (cached) return { ...cached, cached: true };

  const tokens = queryTokens(cleaned);
  const groups = [await searchOnce(karaokeQuery(cleaned))];
  let results = groups[0];

  if (matchedCount(results, cleaned) < 3 && tokens[0] && tokens[0] !== cleaned) {
    groups.push(await searchOnce(karaokeQuery(tokens[0])));
    results = mergeResults(groups);
  }

  const karaokeOnly = results.filter((item) => isKaraokeTitle(item.title, item.author));
  const ranked = splitRankedResults(karaokeOnly, cleaned, { karaoke: true });
  const decorate = (item) => ({
    ...item,
    karaoke: true,
    tooLong: isLongClip(item, MAX_DURATION_SEC),
  });
  const visible = ranked.allResults.slice(0, 24).map(decorate);
  const payload = {
    query: cleaned,
    karaoke: true,
    results: visible,
    allResults: visible,
    hiddenCount: 0,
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
