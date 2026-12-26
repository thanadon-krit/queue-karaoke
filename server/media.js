import { spawn } from "node:child_process";
import { createReadStream } from "node:fs";
import { mkdir, readdir, rm, stat } from "node:fs/promises";
import path from "node:path";
import {
  FFMPEG_BIN,
  FFPROBE_BIN,
  MAX_DURATION_SEC,
  MAX_HEIGHT,
  MODEL_DIR,
  SEPARATOR_BIN,
  SEPARATOR_MODEL,
  YTDLP_BIN,
  YTDLP_COOKIES,
  YTDLP_PROXY,
} from "./config.js";
import {
  cachePaths,
  ensureCacheRoot,
  evictCache,
  fileExists,
  readJson,
  writeJson,
} from "./cache.js";
import { isKaraokeTitle } from "./karaoke.js";
import { fetchLyrics } from "./lyrics.js";

const jobs = new Map();
const listeners = new Set();
let downloadChain = Promise.resolve();
let separateChain = Promise.resolve();
let separating = false;

function now() {
  return Date.now();
}

function defaultMeta(videoId, extra = {}) {
  return {
    videoId,
    title: extra.title || "",
    author: extra.author || "",
    durationSec: extra.durationSec || 0,
    karaoke: Boolean(extra.karaoke),
    status: "queued",
    instrumental: extra.karaoke ? "skipped" : "pending",
    lyrics: "pending",
    error: "",
    updatedAt: now(),
  };
}

export function onMediaChange(fn) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}

function emit(videoId) {
  for (const fn of listeners) fn(videoId);
}

async function loadMeta(videoId) {
  const paths = cachePaths(videoId);
  return (await readJson(paths.meta, null)) || defaultMeta(videoId);
}

async function saveMeta(meta) {
  const paths = cachePaths(meta.videoId);
  await mkdir(paths.dir, { recursive: true });
  meta.updatedAt = now();
  await writeJson(paths.meta, meta);
  jobs.set(meta.videoId, meta);
  emit(meta.videoId);
  return meta;
}

export async function getMediaState(videoId) {
  if (jobs.has(videoId)) return jobs.get(videoId);
  const meta = await loadMeta(videoId);
  const paths = cachePaths(videoId);
  if (await fileExists(paths.video)) meta.status = meta.status === "failed" ? "failed" : "ready";
  if (await fileExists(paths.instrumental)) meta.instrumental = "ready";
  jobs.set(videoId, meta);
  return meta;
}

function run(bin, args, { timeoutMs = 180000, cwd, env } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stderr = "";
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error(`${bin} ทำงานนานเกินไป`));
    }, timeoutMs);
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
      if (stderr.length > 8000) stderr = stderr.slice(-8000);
    });
    child.on("error", (error) => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (code === 0) resolve();
      else reject(new Error(stderr.trim().split("\n").slice(-6).join(" ") || `${bin} ล้มเหลว`));
    });
  });
}

function youtubeWatchUrl(videoId) {
  return `https://www.youtube.com/watch?v=${videoId}`;
}

function friendlyMediaError(message) {
  const text = String(message || "");
  if (/not a bot|confirm you’re not a bot|confirm you're not a bot|LOGIN_REQUIRED/i.test(text)) {
    return "YouTube บล็อกการดาวน์โหลดจากเครื่องนี้";
  }
  if (/ยาวเกิน/.test(text)) return text;
  if (/duration/i.test(text) && /filter/i.test(text)) return "เพลงนี้ยาวเกิน 12 นาที";
  return text.slice(0, 180) || "เตรียมเพลงไม่สำเร็จ";
}

async function probeDuration(file) {
  return new Promise((resolve) => {
    const child = spawn(
      FFPROBE_BIN,
      ["-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", file],
      { stdio: ["ignore", "pipe", "ignore"] },
    );
    let out = "";
    child.stdout.on("data", (chunk) => {
      out += chunk;
    });
    child.on("close", () => resolve(Math.round(Number(out) || 0)));
    child.on("error", () => resolve(0));
  });
}

async function downloadVideo(meta) {
  const paths = cachePaths(meta.videoId);
  await mkdir(paths.dir, { recursive: true });
  if (await fileExists(paths.video)) return;
  meta.status = "downloading";
  await saveMeta(meta);

  const output = path.join(paths.dir, "video.%(ext)s");
  const args = [
    "--ignore-config",
    "--no-playlist",
    "--no-warnings",
    "--restrict-filenames",
    "--max-filesize",
    "150M",
    "--match-filter",
    `duration <= ${MAX_DURATION_SEC}`,
    "-f",
    `bv*[height<=${MAX_HEIGHT}][ext=mp4]+ba[ext=m4a]/b[height<=${MAX_HEIGHT}][ext=mp4]/b[height<=${MAX_HEIGHT}]/b`,
    "--merge-output-format",
    "mp4",
    "-o",
    output,
  ];
  if (YTDLP_PROXY) args.push("--proxy", YTDLP_PROXY);
  if (YTDLP_COOKIES) args.push("--cookies", YTDLP_COOKIES);
  args.push("--", youtubeWatchUrl(meta.videoId));

  await run(YTDLP_BIN, args, { timeoutMs: 180000 });
  if (!(await fileExists(paths.video))) {
    throw new Error("ดาวน์โหลดวิดีโอไม่สำเร็จ");
  }
  const durationSec = (await probeDuration(paths.video)) || meta.durationSec;
  if (durationSec > MAX_DURATION_SEC) {
    await rm(paths.video, { force: true });
    throw new Error("เพลงนี้ยาวเกิน 12 นาที");
  }
  meta.durationSec = durationSec;
}

async function writeLyrics(meta) {
  const paths = cachePaths(meta.videoId);
  if (await fileExists(paths.lyrics)) {
    meta.lyrics = (await readJson(paths.lyrics, {})).status || "ready";
    return;
  }
  const lyrics = await fetchLyrics({
    title: meta.title,
    author: meta.author,
    duration: meta.durationSec,
  });
  await writeJson(paths.lyrics, lyrics);
  meta.lyrics = lyrics.status;
}

async function separateInstrumental(meta) {
  if (meta.karaoke) {
    meta.instrumental = "skipped";
    return;
  }
  const paths = cachePaths(meta.videoId);
  if (await fileExists(paths.instrumental)) {
    meta.instrumental = "ready";
    return;
  }
  meta.instrumental = "working";
  meta.status = "ready";
  await saveMeta(meta);

  await mkdir(paths.work, { recursive: true });
  await mkdir(MODEL_DIR, { recursive: true });
  const wav = path.join(paths.work, "audio.wav");
  await run(FFMPEG_BIN, ["-y", "-i", paths.video, "-vn", "-ac", "2", "-ar", "44100", wav], {
    timeoutMs: 120000,
  });
  await run(
    SEPARATOR_BIN,
    [
      wav,
      "--model_filename",
      SEPARATOR_MODEL,
      "--model_file_dir",
      MODEL_DIR,
      "--output_dir",
      paths.work,
      "--output_format",
      "WAV",
    ],
    {
      timeoutMs: 12 * 60 * 1000,
      env: {
        OMP_NUM_THREADS: "2",
        MKL_NUM_THREADS: "2",
        OPENBLAS_NUM_THREADS: "2",
      },
    },
  );

  const files = await readdir(paths.work);
  const instrumentalWav = files.find((name) => /instrumental|no.?vocals/i.test(name) && name.endsWith(".wav"));
  if (!instrumentalWav) throw new Error("แยกดนตรีล้วนไม่สำเร็จ");
  await run(
    FFMPEG_BIN,
    ["-y", "-i", path.join(paths.work, instrumentalWav), "-c:a", "aac", "-b:a", "192k", paths.instrumental],
    { timeoutMs: 120000 },
  );
  await rm(paths.work, { recursive: true, force: true });
  meta.instrumental = "ready";
}

async function processVideo(videoId, extra, keepIds) {
  await ensureCacheRoot();
  const current = await getMediaState(videoId);
  const meta = {
    ...defaultMeta(videoId, extra),
    ...current,
    title: extra.title || current.title,
    author: extra.author || current.author,
    durationSec: extra.durationSec || current.durationSec,
    karaoke: extra.karaoke ?? current.karaoke ?? isKaraokeTitle(extra.title, extra.author),
  };
  if (meta.karaoke) meta.instrumental = meta.instrumental === "ready" ? "ready" : "skipped";

  try {
    await downloadVideo(meta);
    meta.status = "ready";
    meta.error = "";
    await saveMeta(meta);
    await writeLyrics(meta);
    await saveMeta(meta);
  } catch (error) {
    meta.status = "failed";
    meta.error = friendlyMediaError(error.message);
    await saveMeta(meta);
    return meta;
  }

  if (!meta.karaoke && meta.instrumental !== "ready") {
    separateChain = separateChain.then(async () => {
      separating = true;
      try {
        const latest = await getMediaState(videoId);
        await separateInstrumental(latest);
        latest.status = "ready";
        await saveMeta(latest);
      } catch (error) {
        const latest = await getMediaState(videoId);
        latest.instrumental = "failed";
        latest.error = error.message || "แยกเสียงร้องไม่สำเร็จ";
        await saveMeta(latest);
      } finally {
        separating = false;
        await evictCache(keepIds()).catch(() => undefined);
      }
    });
  }

  await evictCache(keepIds()).catch(() => undefined);
  return meta;
}

export function enqueueMedia(videoId, extra = {}, keepIds = () => new Set()) {
  const pending = downloadChain.then(() => processVideo(videoId, extra, keepIds));
  downloadChain = pending.catch(() => undefined);
  getMediaState(videoId).then((meta) => {
    if (meta.status === "queued" || !meta.status) {
      meta.status = "queued";
      saveMeta({ ...meta, ...extra, videoId }).catch(() => undefined);
    }
  });
  return pending;
}

export function isSeparating() {
  return separating;
}

export async function serveCachedFile(req, res, videoId, kind) {
  const paths = cachePaths(videoId);
  const file = kind === "instrumental" ? paths.instrumental : paths.video;
  if (!(await fileExists(file))) {
    res.status(404).json({ error: "ยังไม่มีไฟล์เพลงนี้" });
    return;
  }
  const info = await stat(file);
  const type = kind === "instrumental" ? "audio/mp4" : "video/mp4";
  const range = req.headers.range;
  res.setHeader("Accept-Ranges", "bytes");
  res.setHeader("Content-Type", type);
  res.setHeader("Cache-Control", "private, max-age=3600");

  if (!range) {
    res.setHeader("Content-Length", info.size);
    createReadStream(file).pipe(res);
    return;
  }

  const match = /bytes=(\d*)-(\d*)/.exec(range);
  if (!match) {
    res.status(416).end();
    return;
  }
  const start = match[1] ? Number(match[1]) : 0;
  const end = match[2] ? Number(match[2]) : info.size - 1;
  if (start >= info.size || end >= info.size || start > end) {
    res.status(416).setHeader("Content-Range", `bytes */${info.size}`).end();
    return;
  }
  res.status(206);
  res.setHeader("Content-Range", `bytes ${start}-${end}/${info.size}`);
  res.setHeader("Content-Length", end - start + 1);
  createReadStream(file, { start, end }).pipe(res);
}

export async function readLyrics(videoId) {
  const paths = cachePaths(videoId);
  return (await readJson(paths.lyrics, null)) || { status: "missing", synced: [], plain: "" };
}

export function youtubeOnlyUrl(videoId) {
  return youtubeWatchUrl(videoId);
}
