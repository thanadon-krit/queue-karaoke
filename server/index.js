import { createServer } from "node:http";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import express from "express";
import QRCode from "qrcode";
import {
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
  serializeStore,
  skipCurrent,
  startPlayback,
  updateSettings,
} from "./rooms.js";
import { extractVideoId, fetchVideoMeta } from "./youtube.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, "..");
const PUBLIC_DIR = path.join(ROOT, "public");
const DATA_DIR = path.join(ROOT, "data");
const DATA_FILE = path.join(DATA_DIR, "rooms.json");
const PORT = Number(process.env.PORT || 3000);
const HOST = process.env.HOST || "0.0.0.0";

const store = createStore();
const listeners = new Map();
const rateBuckets = new Map();
let saveTimer = null;

function clientIp(req) {
  const forwarded = req.headers["x-forwarded-for"];
  if (typeof forwarded === "string" && forwarded.trim()) {
    return forwarded.split(",")[0].trim();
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
  if (typeof req.query.token === "string") return req.query.token;
  return "";
}

function sendError(res, error) {
  const status = error.status || 500;
  res.status(status).json({ error: error.message || "เกิดข้อผิดพลาด" });
}

function roomListeners(roomId) {
  if (!listeners.has(roomId)) listeners.set(roomId, new Set());
  return listeners.get(roomId);
}

function broadcast(room) {
  const payload = `event: state\ndata: ${JSON.stringify(publicState(room))}\n\n`;
  for (const res of roomListeners(room.id)) {
    res.write(payload);
  }
}

async function loadStore() {
  try {
    const raw = await readFile(DATA_FILE, "utf8");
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
      await writeFile(DATA_FILE, JSON.stringify(serializeStore(store)), "utf8");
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

const app = express();
app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(express.json({ limit: "16kb" }));
app.use((req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Referrer-Policy", "strict-origin-when-cross-origin");
  res.setHeader(
    "Content-Security-Policy",
    [
      "default-src 'self'",
      "script-src 'self' 'unsafe-eval' https://www.youtube.com https://s.ytimg.com",
      "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
      "font-src 'self' https://fonts.gstatic.com",
      "img-src 'self' data: https://i.ytimg.com https://img.youtube.com",
      "frame-src https://www.youtube.com https://www.youtube-nocookie.com",
      "connect-src 'self'",
    ].join("; "),
  );
  next();
});

app.get("/api/health", (_req, res) => {
  res.json({ ok: true });
});

app.post("/api/rooms", (req, res) => {
  if (!rateLimit(`create:${clientIp(req)}`, 12, 10 * 60 * 1000)) {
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

app.get("/api/rooms/:roomId", (req, res) => {
  try {
    const room = getRoom(store, req.params.roomId);
    res.json({ room: publicState(room) });
  } catch (error) {
    sendError(res, error);
  }
});

app.post("/api/rooms/:roomId/join", (req, res) => {
  if (!rateLimit(`join:${clientIp(req)}`, 30, 10 * 60 * 1000)) {
    return res.status(429).json({ error: "เข้าห้องบ่อยเกินไป กรุณารอสักครู่" });
  }
  try {
    const room = getRoom(store, req.params.roomId);
    const guest = joinRoom(room, req.body?.nickname);
    scheduleSave();
    broadcast(room);
    res.status(201).json({
      guest: { id: guest.id, nickname: guest.nickname },
      guestToken: guest.token,
      room: publicState(room),
    });
  } catch (error) {
    sendError(res, error);
  }
});

app.get("/api/rooms/:roomId/events", (req, res) => {
  try {
    const room = getRoom(store, req.params.roomId);
    res.writeHead(200, {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(`event: state\ndata: ${JSON.stringify(publicState(room))}\n\n`);
    const set = roomListeners(room.id);
    set.add(res);
    const heartbeat = setInterval(() => {
      res.write("event: ping\ndata: {}\n\n");
    }, 20000);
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

app.post("/api/rooms/:roomId/songs", async (req, res) => {
  if (!rateLimit(`add:${clientIp(req)}`, 40, 10 * 60 * 1000)) {
    return res.status(429).json({ error: "เพิ่มเพลงบ่อยเกินไป กรุณารอสักครู่" });
  }
  try {
    const room = getRoom(store, req.params.roomId);
    const guest = requireGuest(room, bearer(req));
    const videoId = extractVideoId(req.body?.url);
    if (!videoId) {
      return res.status(400).json({ error: "ลิงก์ YouTube ไม่ถูกต้อง" });
    }
    const meta = await fetchVideoMeta(videoId);
    const song = addSong(room, guest, meta);
    scheduleSave();
    broadcast(room);
    res.status(201).json({ song, room: publicState(room) });
  } catch (error) {
    sendError(res, error);
  }
});

function hostAction(handler) {
  return (req, res) => {
    try {
      const room = getRoom(store, req.params.roomId);
      requireHost(room, bearer(req));
      const result = mutate(room, res, () => handler(room, req));
      if (result !== undefined || !res.headersSent) {
        if (!res.headersSent) res.json({ room: publicState(room), result: result ?? null });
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

await loadStore();
setInterval(() => {
  pruneIdleRooms(store);
  scheduleSave();
}, 30 * 60 * 1000);

const server = createServer(app);
server.listen(PORT, HOST, () => {
  console.log(`คิวร้อง พร้อมที่ http://${HOST}:${PORT}`);
});
