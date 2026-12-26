import { spawn } from "node:child_process";
import { Innertube } from "youtubei.js";
import { YTDLP_BIN, YTDLP_PROXY } from "./config.js";
import { karaokeQuery, parseDurationText } from "./karaoke.js";
import { extractVideoId } from "./youtube.js";

let innertubePromise = null;

async function getInnertube() {
  if (!innertubePromise) {
    innertubePromise = Innertube.create({
      lang: "th",
      location: "TH",
      retrieve_player: false,
    }).catch((error) => {
      innertubePromise = null;
      throw error;
    });
  }
  return innertubePromise;
}

function textOf(value) {
  if (!value) return "";
  if (typeof value === "string") return value;
  if (typeof value.text === "string") return value.text;
  if (Array.isArray(value.runs)) return value.runs.map((run) => run.text || "").join("");
  return String(value);
}

function normalizeResult(item) {
  const videoId = extractVideoId(item.videoId || item.id || "");
  if (!videoId) return null;
  const durationSec = item.durationSec || parseDurationText(item.duration) || 0;
  return {
    videoId,
    title: String(item.title || "วิดีโอ YouTube").slice(0, 200),
    author: String(item.author || "").slice(0, 120),
    thumbnail: item.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    durationSec,
    duration: item.duration || "",
  };
}

async function searchWithYoutubeJs(query) {
  const yt = await getInnertube();
  const search = await yt.search(query, { type: "video" });
  const videos = search.videos || [];
  return videos
    .map((video) =>
      normalizeResult({
        videoId: video.id || video.video_id,
        title: textOf(video.title),
        author: video.author?.name || textOf(video.author),
        thumbnail: video.thumbnails?.[0]?.url,
        duration: video.duration?.text,
        durationSec: video.duration?.seconds,
      }),
    )
    .filter(Boolean)
    .slice(0, 18);
}

function runYtDlp(args, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const child = spawn(YTDLP_BIN, args, {
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("ค้นหาเพลงนานเกินไป"));
    }, timeoutMs);
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve(stdout);
      else reject(new Error(stderr.trim() || "ค้นหาด้วย yt-dlp ไม่สำเร็จ"));
    });
  });
}

async function searchWithYtDlp(query) {
  const args = [
    "--flat-playlist",
    "--dump-json",
    "--no-warnings",
    "--skip-download",
    `ytsearch18:${query}`,
  ];
  if (YTDLP_PROXY) args.unshift("--proxy", YTDLP_PROXY);
  const stdout = await runYtDlp(args);
  return stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        const data = JSON.parse(line);
        return normalizeResult({
          videoId: data.id,
          title: data.title,
          author: data.channel || data.uploader || "",
          thumbnail: data.thumbnail,
          durationSec: data.duration,
        });
      } catch {
        return null;
      }
    })
    .filter(Boolean);
}

export async function searchVideos(query, { karaoke = false } = {}) {
  const finalQuery = karaoke ? karaokeQuery(query) : query;
  try {
    const results = await searchWithYoutubeJs(finalQuery);
    if (results.length) return results;
  } catch (error) {
    console.error("ค้นหาด้วย YouTube.js ไม่สำเร็จ", error.message);
  }
  return searchWithYtDlp(finalQuery);
}
