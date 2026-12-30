import { spawn } from "node:child_process";
import { config } from "./config.js";
import { youtubeWatchUrl } from "./youtube.js";

let activeJobs = 0;
const waiters = [];

function acquire() {
  if (activeJobs < config.maxYtdlpJobs) {
    activeJobs += 1;
    return Promise.resolve();
  }
  return new Promise((resolve) => waiters.push(resolve)).then(() => {
    activeJobs += 1;
  });
}

function release() {
  activeJobs = Math.max(0, activeJobs - 1);
  const next = waiters.shift();
  if (next) next();
}

function baseArgs() {
  const args = ["--no-warnings", "--no-progress", "--js-runtimes", "deno,node"];
  if (config.ytdlpCookies) args.push("--cookies", config.ytdlpCookies);
  if (config.ytdlpProxy) args.push("--proxy", config.ytdlpProxy);
  return args;
}

export function runYtdlp(args, { timeoutMs = 30000, input } = {}) {
  return acquire().then(
    () =>
      new Promise((resolve, reject) => {
        const child = spawn(config.ytdlpBin, [...baseArgs(), ...args], {
          stdio: ["ignore", "pipe", "pipe"],
        });
        let stdout = "";
        let stderr = "";
        const timer = setTimeout(() => {
          child.kill("SIGKILL");
          reject(new Error("ค้นหรืออ่านคลิปช้าเกินไป"));
        }, timeoutMs);
        child.stdout.on("data", (chunk) => {
          stdout += chunk;
          if (stdout.length > 8_000_000) {
            child.kill("SIGKILL");
            reject(new Error("ผลลัพธ์จากตัวดึงคลิปใหญ่เกินไป"));
          }
        });
        child.stderr.on("data", (chunk) => {
          stderr += chunk;
          if (stderr.length > 20_000) stderr = stderr.slice(-20_000);
        });
        child.on("error", (error) => {
          clearTimeout(timer);
          release();
          reject(error);
        });
        child.on("close", (code) => {
          clearTimeout(timer);
          release();
          if (code === 0) resolve(stdout);
          else reject(new Error(friendlyYtdlpError(stderr) || `yt-dlp จบด้วยรหัส ${code}`));
        });
        if (input) child.stdin.end(input);
      }),
  );
}

export function friendlyYtdlpError(stderr) {
  const text = String(stderr || "");
  if (/sign in to confirm|not a bot|confirm you’re not a bot|confirm you're not a bot/i.test(text)) {
    return "YouTube บล็อกไอพีของเซิร์ฟเวอร์";
  }
  if (/http error 429|too many requests/i.test(text)) {
    return "YouTube จำกัดคำขอจากเซิร์ฟเวอร์ชั่วคราว";
  }
  if (/video unavailable|private video|copyright/i.test(text)) {
    return "คลิปนี้เปิดจากเซิร์ฟเวอร์ไม่ได้";
  }
  const line = text
    .split("\n")
    .map((item) => item.trim())
    .filter(Boolean)
    .at(-1);
  return line ? line.slice(0, 180) : "";
}

export async function ytdlpVersion() {
  const out = await runYtdlp(["--version"], { timeoutMs: 8000 });
  return out.trim();
}

export async function searchYoutube(query, limit = 15) {
  const stdout = await runYtdlp(
    ["--flat-playlist", "--dump-json", "--skip-download", `ytsearch${limit}:${query}`],
    { timeoutMs: 25000 },
  );
  return stdout
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      try {
        return JSON.parse(line);
      } catch {
        return null;
      }
    })
    .filter(Boolean)
    .map((item) => ({
      videoId: item.id,
      title: item.title || "วิดีโอ YouTube",
      author: item.channel || item.uploader || "",
      durationSec: Number(item.duration) || 0,
      thumbnail: item.thumbnail || (item.id ? `https://i.ytimg.com/vi/${item.id}/hqdefault.jpg` : ""),
    }))
    .filter((item) => item.videoId);
}

export async function dumpVideo(videoId) {
  const stdout = await runYtdlp(["--dump-json", "--no-playlist", "--skip-download", youtubeWatchUrl(videoId)], {
    timeoutMs: 35000,
  });
  return JSON.parse(stdout);
}

export function pickPlayback(info, maxHeight = config.maxHeight) {
  const formats = Array.isArray(info.formats) ? info.formats : [];
  const progressive = formats
    .filter(
      (fmt) =>
        fmt.url &&
        fmt.vcodec &&
        fmt.vcodec !== "none" &&
        fmt.acodec &&
        fmt.acodec !== "none" &&
        (!fmt.height || fmt.height <= maxHeight),
    )
    .sort((a, b) => (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0));
  if (progressive[0]) {
    return {
      mode: "progressive",
      url: progressive[0].url,
      mime: progressive[0].ext === "webm" ? "video/webm" : "video/mp4",
      height: progressive[0].height || 0,
    };
  }
  const video = formats
    .filter((fmt) => fmt.url && fmt.vcodec && fmt.vcodec !== "none" && (!fmt.acodec || fmt.acodec === "none"))
    .filter((fmt) => !fmt.height || fmt.height <= maxHeight)
    .sort((a, b) => (b.height || 0) - (a.height || 0) || (b.tbr || 0) - (a.tbr || 0))[0];
  const audio = formats
    .filter((fmt) => fmt.url && fmt.acodec && fmt.acodec !== "none" && (!fmt.vcodec || fmt.vcodec === "none"))
    .sort((a, b) => (b.abr || b.tbr || 0) - (a.abr || a.tbr || 0))[0];
  if (video && audio) {
    return { mode: "dash", videoUrl: video.url, audioUrl: audio.url, mime: "video/mp4", height: video.height || 0 };
  }
  if (info.url) {
    return { mode: "progressive", url: info.url, mime: "video/mp4", height: info.height || 0 };
  }
  throw new Error("ไม่พบไฟล์เล่นของคลิปนี้");
}
