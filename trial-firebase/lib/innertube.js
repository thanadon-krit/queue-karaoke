import { extractVideoId } from "./youtube.js";
import { parseDurationText, safeThumbnail } from "./karaoke.js";

const WEB_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/124.0.0.0 Safari/537.36";

function textOf(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value.simpleText === "string") return value.simpleText;
  if (Array.isArray(value.runs)) return value.runs.map((run) => run.text || "").join("");
  if (typeof value.content === "string") return value.content;
  return "";
}

function parseVideoRenderer(renderer) {
  const videoId = extractVideoId(renderer?.videoId || "");
  if (!videoId) return null;
  const duration = textOf(renderer.lengthText);
  return {
    videoId,
    title: textOf(renderer.title).slice(0, 200) || "วิดีโอ YouTube",
    author: (textOf(renderer.ownerText) || textOf(renderer.shortBylineText)).slice(0, 120),
    thumbnail: safeThumbnail(renderer.thumbnail?.thumbnails?.[0]?.url, videoId),
    duration,
    durationSec: parseDurationText(duration),
  };
}

function collectVideos(node, out, depth = 0) {
  if (!node || typeof node !== "object" || depth > 18 || out.size >= 24) return;
  if (Array.isArray(node)) {
    for (const item of node) collectVideos(item, out, depth + 1);
    return;
  }
  if (node.videoRenderer) {
    const parsed = parseVideoRenderer(node.videoRenderer);
    if (parsed && !out.has(parsed.videoId)) out.set(parsed.videoId, parsed);
  }
  for (const [key, value] of Object.entries(node)) {
    if (key === "videoRenderer") continue;
    collectVideos(value, out, depth + 1);
  }
}

export async function searchInnertube(query, { limit = 18 } = {}) {
  const q = String(query || "").trim().slice(0, 80);
  if (!q) return [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 9000);
  try {
    const response = await fetch("https://www.youtube.com/youtubei/v1/search?prettyPrint=false", {
      method: "POST",
      signal: controller.signal,
      headers: {
        "content-type": "application/json",
        "user-agent": WEB_UA,
        accept: "application/json",
      },
      body: JSON.stringify({
        query: q,
        context: {
          client: {
            clientName: "WEB",
            clientVersion: "2.20251201.00.00",
            hl: "th",
            gl: "TH",
          },
        },
      }),
    });
    if (!response.ok) {
      throw new Error(`ค้นหา YouTube ไม่สำเร็จ (${response.status})`);
    }
    const data = await response.json();
    const found = new Map();
    collectVideos(data, found);
    return [...found.values()].slice(0, limit);
  } finally {
    clearTimeout(timer);
  }
}

export async function searchYoutubeDataApi(query, apiKey, { limit = 18 } = {}) {
  const q = String(query || "").trim().slice(0, 80);
  if (!q || !apiKey) return [];
  const searchUrl = new URL("https://www.googleapis.com/youtube/v3/search");
  searchUrl.searchParams.set("part", "snippet");
  searchUrl.searchParams.set("type", "video");
  searchUrl.searchParams.set("maxResults", String(Math.min(25, limit)));
  searchUrl.searchParams.set("q", q);
  searchUrl.searchParams.set("key", apiKey);
  const searchRes = await fetch(searchUrl);
  if (!searchRes.ok) throw new Error("ค้นหาด้วย YouTube Data API ไม่สำเร็จ");
  const searchData = await searchRes.json();
  const ids = (searchData.items || [])
    .map((item) => extractVideoId(item.id?.videoId || ""))
    .filter(Boolean);
  if (!ids.length) return [];
  const videoUrl = new URL("https://www.googleapis.com/youtube/v3/videos");
  videoUrl.searchParams.set("part", "contentDetails,snippet");
  videoUrl.searchParams.set("id", ids.join(","));
  videoUrl.searchParams.set("key", apiKey);
  const videoRes = await fetch(videoUrl);
  const videoData = videoRes.ok ? await videoRes.json() : { items: [] };
  const byId = new Map((videoData.items || []).map((item) => [item.id, item]));
  return ids.map((videoId) => {
    const item = byId.get(videoId) || {};
    const snippet = item.snippet || searchData.items.find((row) => row.id?.videoId === videoId)?.snippet || {};
    const durationSec = parseIsoDuration(item.contentDetails?.duration);
    return {
      videoId,
      title: String(snippet.title || "วิดีโอ YouTube").slice(0, 200),
      author: String(snippet.channelTitle || "").slice(0, 120),
      thumbnail: safeThumbnail(snippet.thumbnails?.medium?.url || snippet.thumbnails?.default?.url, videoId),
      durationSec,
      duration: "",
    };
  });
}

function parseIsoDuration(value) {
  const match = String(value || "").match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
  if (!match) return 0;
  return Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0);
}
