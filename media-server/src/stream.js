import { spawn } from "node:child_process";
import { createLruCache } from "./cache.js";
import { config } from "./config.js";
import { dumpVideo, pickPlayback } from "./ytdlp.js";
import { assertAllowedMediaUrl, isVideoId } from "./youtube.js";

const infoCache = createLruCache({ max: config.infoCacheMax, ttlMs: 4 * 60 * 1000 });

export async function videoInfo(videoId) {
  if (!isVideoId(videoId)) throw new Error("รหัสคลิปไม่ถูกต้อง");
  const cached = infoCache.read(videoId);
  if (cached) return cached;
  const info = await dumpVideo(videoId);
  const durationSec = Number(info.duration) || 0;
  if (durationSec > config.maxDurationSec) {
    throw new Error("คลิปนี้ยาวเกิน 12 นาที");
  }
  const playback = pickPlayback(info, config.maxHeight);
  const payload = {
    videoId,
    title: info.title || "",
    author: info.channel || info.uploader || "",
    durationSec,
    thumbnail: info.thumbnail || `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    playback,
  };
  infoCache.write(videoId, payload);
  return payload;
}

function copyMediaHeaders(upstream, res, extra = {}) {
  const headers = {
    "cache-control": "no-store",
    "accept-ranges": upstream.headers.get("accept-ranges") || "bytes",
    ...extra,
  };
  for (const name of ["content-type", "content-length", "content-range"]) {
    const value = upstream.headers.get(name);
    if (value) headers[name] = value;
  }
  res.writeHead(upstream.status, headers);
}

async function proxyProgressive(req, res, mediaUrl, mime) {
  const url = assertAllowedMediaUrl(mediaUrl);
  const headers = {
    "user-agent": "Mozilla/5.0",
    accept: "*/*",
  };
  if (req.headers.range) headers.range = req.headers.range;
  const upstream = await fetch(url, { headers, redirect: "follow" });
  const finalUrl = assertAllowedMediaUrl(upstream.url);
  if (!finalUrl) throw new Error("อนุญาตเฉพาะสื่อจาก YouTube");
  if (!upstream.ok && upstream.status !== 206) {
    throw new Error("ดึงสื่อจาก YouTube ไม่สำเร็จ");
  }
  const type = upstream.headers.get("content-type") || mime || "video/mp4";
  if (!/^(video|audio|application\/octet-stream)/i.test(type) && !/mpegurl/i.test(type)) {
    throw new Error("ชนิดไฟล์สื่อไม่ถูกต้อง");
  }
  copyMediaHeaders(upstream, res, { "content-type": type });
  if (!upstream.body) {
    res.end();
    return;
  }
  const reader = upstream.body.getReader();
  req.on("close", () => reader.cancel().catch(() => undefined));
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (!res.write(Buffer.from(value))) {
      await new Promise((resolve) => res.once("drain", resolve));
    }
  }
  res.end();
}

function pipeFfmpeg(req, res, playback, startSec) {
  const videoUrl = assertAllowedMediaUrl(playback.videoUrl).toString();
  const audioUrl = assertAllowedMediaUrl(playback.audioUrl).toString();
  const args = ["-hide_banner", "-loglevel", "error"];
  if (startSec > 0) args.push("-ss", String(startSec));
  args.push(
    "-reconnect",
    "1",
    "-reconnect_streamed",
    "1",
    "-i",
    videoUrl,
    "-reconnect",
    "1",
    "-reconnect_streamed",
    "1",
    "-i",
    audioUrl,
    "-map",
    "0:v:0",
    "-map",
    "1:a:0",
    "-c",
    "copy",
    "-f",
    "mp4",
    "-movflags",
    "frag_keyframe+empty_moov+default_base_moof",
    "pipe:1",
  );
  const child = spawn(config.ffmpegBin, args, { stdio: ["ignore", "pipe", "pipe"] });
  res.writeHead(200, {
    "content-type": "video/mp4",
    "cache-control": "no-store",
    "accept-ranges": "none",
  });
  child.stdout.pipe(res);
  const stop = () => {
    child.kill("SIGKILL");
  };
  req.on("close", stop);
  res.on("close", stop);
  child.on("error", () => {
    if (!res.headersSent) res.writeHead(502);
    res.end();
  });
}

export async function streamVideo(req, res, videoId, startSec = 0) {
  const info = await videoInfo(videoId);
  if (info.playback.mode === "progressive") {
    await proxyProgressive(req, res, info.playback.url, info.playback.mime);
    return info;
  }
  pipeFfmpeg(req, res, info.playback, startSec);
  return info;
}
