import { createServer } from "node:http";
import { assertConfig, config } from "./config.js";
import {
  issueTicket,
  loadRoomForUser,
  readTicket,
  ticketFromRequest,
  verifyFirebaseIdToken,
} from "./auth.js";
import { clientIp, rateLimit } from "./rate-limit.js";
import { findCounterpart, searchVideos } from "./search.js";
import { streamVideo, videoInfo } from "./stream.js";
import { ytdlpVersion } from "./ytdlp.js";
import { extractVideoId, isVideoId } from "./youtube.js";
import { cleanSearchQuery, isKaraokeTitle } from "./karaoke.js";

assertConfig();

let ytdlpReady = "";
let youtubeState = "unknown";

function originAllowed(origin) {
  if (!origin) return false;
  return config.allowedOrigins.includes(origin);
}

function corsHeaders(req) {
  const origin = req.headers.origin;
  const headers = {
    "access-control-allow-methods": "GET,POST,OPTIONS",
    "access-control-allow-headers": "authorization,content-type,range,x-room-id",
    "access-control-expose-headers": "accept-ranges,content-range,content-length,content-type",
    "access-control-max-age": "600",
    vary: "Origin",
  };
  if (originAllowed(origin)) headers["access-control-allow-origin"] = origin;
  return headers;
}

function sendJson(res, status, body, extra = {}) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    ...extra,
  });
  res.end(payload);
}

async function readJson(req, limit = 8000) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw new Error("คำขอใหญ่เกินไป");
    chunks.push(chunk);
  }
  if (!chunks.length) return {};
  return JSON.parse(Buffer.concat(chunks).toString("utf8"));
}

async function requireTicket(req, url) {
  const ticket = readTicket(ticketFromRequest(req, url));
  const roomId = url.searchParams.get("room") || req.headers["x-room-id"] || ticket.roomId;
  if (roomId !== ticket.roomId) throw new Error("ตั๋วเข้าถึงไม่ตรงห้อง");
  return ticket;
}

const server = createServer(async (req, res) => {
  const cors = corsHeaders(req);
  for (const [key, value] of Object.entries(cors)) res.setHeader(key, value);

  if (req.method === "OPTIONS") {
    res.writeHead(originAllowed(req.headers.origin) ? 204 : 403);
    res.end();
    return;
  }

  const url = new URL(req.url || "/", `http://${req.headers.host || "localhost"}`);
  const ip = clientIp(req);

  try {
    if (req.method === "GET" && url.pathname === "/health") {
      sendJson(res, 200, {
        ok: true,
        service: "kue-rong-media",
        ytdlp: ytdlpReady || null,
        youtube: youtubeState,
      });
      return;
    }

    if (req.method === "POST" && url.pathname === "/api/session") {
      if (!rateLimit(`session:${ip}`, 40, 10 * 60 * 1000)) {
        sendJson(res, 429, { error: "ขอบ่อยเกินไป กรุณารอสักครู่" });
        return;
      }
      const body = await readJson(req);
      const roomId = String(body.roomId || "").toUpperCase();
      const user = await verifyFirebaseIdToken(body.idToken);
      const access = await loadRoomForUser(roomId, body.idToken, user.uid);
      sendJson(res, 200, {
        ...issueTicket({ roomId, uid: user.uid, isHost: access.isHost }),
        roomId,
        isHost: access.isHost,
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/search") {
      if (!rateLimit(`search:${ip}`, 40, 10 * 60 * 1000)) {
        sendJson(res, 429, { error: "ค้นหาบ่อยเกินไป กรุณารอสักครู่" });
        return;
      }
      await requireTicket(req, url);
      const query = cleanSearchQuery(url.searchParams.get("q"));
      if (query.length < 2) {
        sendJson(res, 400, { error: "พิมพ์ชื่อเพลงอย่างน้อย 2 ตัวอักษร" });
        return;
      }
      const found = await searchVideos(query);
      sendJson(res, 200, found);
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/video") {
      if (!rateLimit(`video:${ip}`, 60, 10 * 60 * 1000)) {
        sendJson(res, 429, { error: "เปิดข้อมูลคลิปบ่อยเกินไป กรุณารอสักครู่" });
        return;
      }
      await requireTicket(req, url);
      const videoId = extractVideoId(url.searchParams.get("v") || "");
      if (!videoId) {
        sendJson(res, 400, { error: "เลือกเพลงจากผลค้นหา หรือวางลิงก์ YouTube" });
        return;
      }
      const info = await videoInfo(videoId);
      sendJson(res, 200, {
        videoId: info.videoId,
        title: info.title,
        author: info.author,
        durationSec: info.durationSec,
        thumbnail: info.thumbnail,
        karaoke: isKaraokeTitle(info.title, info.author),
      });
      return;
    }

    if (req.method === "GET" && url.pathname === "/api/match") {
      if (!rateLimit(`match:${ip}`, 30, 10 * 60 * 1000)) {
        sendJson(res, 429, { error: "จับคู่เพลงบ่อยเกินไป กรุณารอสักครู่" });
        return;
      }
      await requireTicket(req, url);
      const videoId = extractVideoId(url.searchParams.get("v") || "");
      const want = url.searchParams.get("want") === "original" ? "original" : "karaoke";
      if (!videoId) {
        sendJson(res, 400, { error: "รหัสคลิปไม่ถูกต้อง" });
        return;
      }
      let info;
      try {
        info = await videoInfo(videoId);
      } catch {
        info = {
          videoId,
          title: url.searchParams.get("title") || "",
          durationSec: Number(url.searchParams.get("duration") || 0) || 0,
        };
      }
      const match = await findCounterpart(info, want);
      sendJson(res, 200, match);
      return;
    }

    if ((req.method === "GET" || req.method === "HEAD") && url.pathname === "/api/stream") {
      if (!rateLimit(`stream:${ip}`, 80, 10 * 60 * 1000)) {
        sendJson(res, 429, { error: "เปิดสื่อบ่อยเกินไป กรุณารอสักครู่" });
        return;
      }
      const ticket = await requireTicket(req, url);
      if (!ticket.isHost) {
        sendJson(res, 403, { error: "เล่นสื่อได้เฉพาะจอหลักของห้อง" });
        return;
      }
      const videoId = url.searchParams.get("v") || "";
      if (!isVideoId(videoId)) {
        sendJson(res, 400, { error: "รหัสคลิปไม่ถูกต้อง" });
        return;
      }
      if (req.method === "HEAD") {
        await videoInfo(videoId);
        res.writeHead(200, { "content-type": "video/mp4", "accept-ranges": "bytes" });
        res.end();
        return;
      }
      const startSec = Math.max(0, Number(url.searchParams.get("t") || 0) || 0);
      await streamVideo(req, res, videoId, startSec);
      youtubeState = "ok";
      return;
    }

    sendJson(res, 404, { error: "ไม่พบเส้นทางนี้" });
  } catch (error) {
    const message = error.message || "ทำรายการไม่สำเร็จ";
    if (/บล็อกไอพี|YouTube จำกัด/.test(message)) youtubeState = "blocked";
    const status = /ต้อง|ไม่พบ|ไม่ถูกต้อง|หมดอายุ|เฉพาะ|ยาวเกิน|อนุญาต/.test(message) ? 400 : 502;
    if (!res.headersSent) sendJson(res, status, { error: message });
    else res.end();
  }
});

server.listen(config.port, config.host, async () => {
  try {
    ytdlpReady = await ytdlpVersion();
  } catch (error) {
    ytdlpReady = "";
    console.error("ยังเรียก yt-dlp ไม่ได้", error.message);
  }
  console.log(`คิวร้อง media พร้อมที่ http://${config.host}:${config.port}`);
});
