import { timingSafeEqual } from "node:crypto";
import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import express from "express";
import QRCode from "qrcode";
import {
  CACHE_DIR,
  DATA_DIR,
  HOST,
  PORT,
  PUBLIC_DIR,
  ROOMS_FILE,
  loadOwnerAccessCode,
} from "./config.js";
import { isKaraokeTitle, cleanSearchQuery } from "./karaoke.js";
import { MAX_DURATION_SEC } from "./config.js";
import {
  enqueueMedia,
  getMediaState,
  onMediaChange,
  readLyrics,
  serveCachedFile,
} from "./media.js";
import {
  activeVideoIds,
  addSong,
  createRoom,
  createStore,
  finishCurrent,
  getRoom,
  joinRoom,
  markUnplayable,
  moveSong,
  pruneIdleRooms,
  publicState,
  removeSong,
  requireGuest,
  requireHost,
  restoreStore,
  roomsWithVideo,
  serializeStore,
  skipCurrent,
  startPlayback,
  updateSettings,
} from "./rooms.js";
import { fetchVideoDuration, searchVideos } from "./search.js";
import { extractVideoId, fetchVideoMeta, isYoutubeVideoId } from "./youtube.js";
import { assertVideoId } from "./cache.js";

const store = createStore();
const listeners = new Map();
const rateBuckets = new Map();
let saveTimer = null;
let ownerAccessCode = "";

function trustProxyEnabled() {
  return process.env.TRUST_PROXY === "1" || process.env.TRUST_PROXY === "true";
}

function clientIp(req) {
  if (trustProxyEnabled()) {
    return req.ip || req.socket.remoteAddress || "unknown";
  }
  return req.socket.remoteAddress || "unknown";
}

function rateLimit(key, limit, windowMs) {
  const now = Date.now();
  const bucket = rateBuckets.get(key) || [];
  const recent = bucket.filter((stamp) => now - stamp < windowMs);
  if (recent.length >= limit) {
    rateBuckets.set(key, recent);
    return false;
  }
  recent.push(now);
  rateBuckets.set(key, recent);
  return true;
}

function publicOrigin(req) {
  if (process.env.PUBLIC_URL) return process.env.PUBLIC_URL.replace(/\/$/, "");
  const proto = req.headers["x-forwarded-proto"] || req.protocol || "http";
  const host = req.headers["x-forwarded-host"] || req.headers.host;
  return `${proto}://${host}`;
}

function bearer(req) {
  const header = req.headers.authorization || "";
  if (header.startsWith("Bearer ")) return header.slice(7).trim();
  return "";
}

function safeEqual(left, right) {
  const a = Buffer.from(String(left || ""));
  const b = Buffer.from(String(right || ""));
  if (a.length !== b.length) {
    timingSafeEqual(a, a);
    return false;
  }
  return timingSafeEqual(a, b);
}

function sendError(res, error) {
  const status = error.status || 500;
  res.status(status).json({ error: error.message || "เกิดข้อผิดพลาด" });
}

function roomListeners(roomId) {
  if (!listeners.has(roomId)) listeners.set(roomId, new Set());
  return listeners.get(roomId);
}

async function attachMedia(song) {
  if (!song) return null;
  const media = await getMediaState(song.videoId);
  return {
    ...song,
    media: {
      status: media.status,
      instrumental: media.instrumental,
      lyrics: media.lyrics,
      error: media.error || "",
    },
  };
}

async function enrichRoom(room) {
  const state = publicState(room);
  state.current = await attachMedia(state.current);
  state.queue = await Promise.all(state.queue.map((song) => attachMedia(song)));
  return state;
}

async function broadcast(room) {
  const payload = `event: state\ndata: ${JSON.stringify(await enrichRoom(room))}\n\n`;
  for (const res of roomListeners(room.id)) {
    res.write(payload);
  }
}

async function loadStore() {
  try {
    const raw = await readFile(ROOMS_FILE, "utf8");
    restoreStore(store, JSON.parse(raw));
  } catch (error) {
    if (error.code !== "ENOENT") {
      console.error("โหลดข้อมูลห้องไม่สำเร็จ", error);
    }
  }
}

function scheduleSave() {
  if (saveTimer) return;
  saveTimer = setTimeout(async () => {
    saveTimer = null;
    try {
      await mkdir(DATA_DIR, { recursive: true });
      await writeFile(ROOMS_FILE, JSON.stringify(serializeStore(store)), "utf8");
    } catch (error) {
      console.error("บันทึกข้อมูลห้องไม่สำเร็จ", error);
    }
  }, 150);
}

function mutate(room, res, fn) {
  try {
    const result = fn();
    scheduleSave();
    broadcast(room);
    return result;
  } catch (error) {
    sendError(res, error);
    return undefined;
  }
}

function requireMember(room, token) {
  try {
    requireHost(room, token);
    return { role: "host" };
  } catch {
    return { role: "guest", guest: requireGuest(room, token) };
  }
}

function prepareSong(meta) {
  enqueueMedia(
    meta.videoId,
    {
      title: meta.title,
      author: meta.author,
      durationSec: meta.durationSec,
      karaoke: meta.karaoke,
    },
    () => activeVideoIds(store),
  );
}

const app = express();
app.set("trust proxy", trustProxyEnabled() ? 1 : false);
app.disable("x-powered-by");
app.use(express.json({ limit: "16kb" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self'",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: https://i.ytimg.com https://img.youtube.com",
      "media-src 'self'",
      "connect-src 'self'",
    ].join("; "),
  );
  next();
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/rooms", (req, res) => {
  if (!safeEqual(req.body?.accessCode, ownerAccessCode)) {
    if (!rateLimit(`create-fail:${clientIp(req)}`, 8, 10 * 60 * 1000)) {
      return res.status(429).json({ error: "ใส่รหัสเจ้าของผิดบ่อยเกินไป กรุณารอสักครู่" });
    }
    return res.status(403).json({ error: "รหัสเจ้าของไม่ถูกต้อง" });
  }
  if (!rateLimit(`create:${clientIp(req)}`, 8, 10 * 60 * 1000)) {
    return res.status(429).json({ error: "สร้างห้องบ่อยเกินไป กรุณารอสักครู่" });
  }
  try {
    const room = createRoom(store, req.body?.name);
    scheduleSave();
    res.status(201).json({
      room: publicState(room),
      hostToken: room.hostToken,
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/rooms/:roomId", async (req, res) => {
  try {
    const room = getRoom(store, req.params.roomId);
    res.json({ room: await enrichRoom(room) });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/rooms/:roomId/join", async (req, res) => {
  if (!rateLimit(`join:${clientIp(req)}`, 30, 10 * 60 * 1000)) {
    return res.status(429).json({ error: "เข้าห้องบ่อยเกินไป กรุณารอสักครู่" });
  }
  try {
    const room = getRoom(store, req.params.roomId);
    const guest = joinRoom(room, req.body?.nickname);
    scheduleSave();
    await broadcast(room);
    res.status(201).json({
      guest: { id: guest.id, nickname: guest.nickname },
      guestToken: guest.token,
      room: await enrichRoom(room),
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/rooms/:roomId/events", async (req, res) => {
  try {
    const room = getRoom(store, req.params.roomId);
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(`event: state\ndata: ${JSON.stringify(await enrichRoom(room))}\n\n`);
    const set = roomListeners(room.id);
    set.add(res);
    const heartbeat = setInterval(() => {
      res.write("event: ping\ndata: {}\n\n");
    }, 5000);
    req.on("close", () => {
      clearInterval(heartbeat);
      set.delete(res);
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/rooms/:roomId/qr.svg", async (req, res) => {
  try {
    const room = getRoom(store, req.params.roomId);
    const joinUrl = `${publicOrigin(req)}/r/${room.id}`;
    const svg = await QRCode.toString(joinUrl, {
      type: "svg",
      margin: 1,
      width: 280,
      color: { dark: "#1b3344", light: "#ffffff" },
    });
    res.setHeader("Content-Type", "image/svg+xml; charset=utf-8");
    res.setHeader("Cache-Control", "no-store");
    res.send(svg);
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/rooms/:roomId/search", async (req, res) => {
  if (!rateLimit(`search:${clientIp(req)}`, 40, 10 * 60 * 1000)) {
    return res.status(429).json({ error: "ค้นหาบ่อยเกินไป กรุณารอสักครู่" });
  }
  try {
    const room = getRoom(store, req.params.roomId);
    requireMember(room, bearer(req));
    const query = cleanSearchQuery(req.query.q);
    if (query.length < 2) {
      return res.status(400).json({ error: "พิมพ์ชื่อเพลงอย่างน้อย 2 ตัวอักษร" });
    }
    const karaoke = req.query.karaoke === "1" || req.query.karaoke === "true";
    const found = await searchVideos(query, { karaoke });
    const decorate = (item) => ({
      ...item,
      karaoke: isKaraokeTitle(item.title, item.author),
    });
    res.json({
      query,
      karaoke,
      results: found.results.map(decorate),
      allResults: found.allResults.map(decorate),
      hiddenCount: found.hiddenCount,
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/rooms/:roomId/songs", async (req, res) => {
  if (!rateLimit(`add:${clientIp(req)}`, 40, 10 * 60 * 1000)) {
    return res.status(429).json({ error: "เพิ่มเพลงบ่อยเกินไป กรุณารอสักครู่" });
  }
  try {
    const room = getRoom(store, req.params.roomId);
    const guest = requireGuest(room, bearer(req));
    const videoId = extractVideoId(req.body?.videoId || req.body?.url);
    if (!videoId) {
      return res.status(400).json({ error: "เลือกเพลงจากผลค้นหา หรือวางลิงก์ YouTube" });
    }
    const meta = await fetchVideoMeta(videoId);
    const probed = await fetchVideoDuration(videoId);
    meta.durationSec = probed || Number(req.body?.durationSec) || 0;
    if (meta.durationSec > MAX_DURATION_SEC) {
      return res.status(400).json({ error: "คลิปนี้ยาวเกิน 12 นาที เล่นและแยกเสียงในแอปไม่ได้" });
    }
    meta.karaoke = isKaraokeTitle(meta.title, meta.author);
    const song = addSong(room, guest, meta);
    prepareSong(meta);
    scheduleSave();
    await broadcast(room);
    res.status(201).json({ song, room: await enrichRoom(room) });
  } catch (error) {
    sendError(res, error);
  }
});

function hostAction(handler) {
  return async (req, res) => {
    try {
      const room = getRoom(store, req.params.roomId);
      requireHost(room, bearer(req));
      const result = mutate(room, res, () => handler(room, req));
      if (result !== undefined || !res.headersSent) {
        if (!res.headersSent) res.json({ room: await enrichRoom(room), result: result ?? null });
      }
    } catch (error) {
      sendError(res, error);
    }
  };
}

app.post("/api/rooms/:roomId/play", hostAction((room) => startPlayback(room)));
app.post("/api/rooms/:roomId/skip", hostAction((room) => skipCurrent(room)));
app.post("/api/rooms/:roomId/ended", hostAction((room, req) => finishCurrent(room, req.body?.songId)));
app.post("/api/rooms/:roomId/unplayable", hostAction((room, req) => markUnplayable(room, req.body?.songId)));
app.post("/api/rooms/:roomId/settings", hostAction((room, req) => updateSettings(room, req.body || {})));
app.post("/api/rooms/:roomId/queue/move", hostAction((room, req) => moveSong(room, req.body?.songId, req.body?.direction)));
app.post("/api/rooms/:roomId/queue/remove", hostAction((room, req) => removeSong(room, req.body?.songId)));

app.get("/api/media/:videoId/video", async (req, res) => {
  if (!rateLimit(`media:${clientIp(req)}`, 4000, 10 * 60 * 1000)) {
    return res.status(429).json({ error: "เปิดไฟล์บ่อยเกินไป กรุณารอสักครู่" });
  }
  try {
    const videoId = assertVideoId(req.params.videoId);
    if (!activeVideoIds(store).has(videoId) && !(await getMediaState(videoId)).status) {
      return res.status(404).json({ error: "ไม่พบไฟล์นี้" });
    }
    await serveCachedFile(req, res, videoId, "video");
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/media/:videoId/instrumental", async (req, res) => {
  if (!rateLimit(`media:${clientIp(req)}`, 4000, 10 * 60 * 1000)) {
    return res.status(429).json({ error: "เปิดไฟล์บ่อยเกินไป กรุณารอสักครู่" });
  }
  try {
    const videoId = assertVideoId(req.params.videoId);
    await serveCachedFile(req, res, videoId, "instrumental");
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/media/:videoId/lyrics", async (req, res) => {
  try {
    const videoId = assertVideoId(req.params.videoId);
    res.json(await readLyrics(videoId));
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/host/:roomId", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "host.html"));
});

app.get("/r/:roomId", (_req, res) => {
  res.sendFile(path.join(PUBLIC_DIR, "guest.html"));
});

app.use(express.static(PUBLIC_DIR, { extensions: ["html"] }));

app.use((req, res) => {
  if (req.path.startsWith("/api/")) {
    return res.status(404).json({ error: "ไม่พบรายการนี้" });
  }
  res.status(404).sendFile(path.join(PUBLIC_DIR, "index.html"));
});

onMediaChange((videoId) => {
  for (const room of roomsWithVideo(store, videoId)) {
    broadcast(room);
  }
});

ownerAccessCode = await loadOwnerAccessCode();
await mkdir(CACHE_DIR, { recursive: true });
await loadStore();
setInterval(() => {
  pruneIdleRooms(store);
  scheduleSave();
}, 30 * 60 * 1000);

const server = createServer(app);
server.listen(PORT, HOST, () => {
  console.log(`คิวร้อง พร้อมที่ http://${HOST}:${PORT}`);
});

export { isYoutubeVideoId };
