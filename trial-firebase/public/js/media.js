import { mediaConfig } from "./media-config.js";
import { ensureAuth } from "./firebase-app.js";

const serverUrl = String(mediaConfig.serverUrl || "").replace(/\/$/, "");

let wakePromise = null;
let session = null;
let available = false;

export function mediaServerConfigured() {
  return Boolean(serverUrl);
}

export function mediaServerReady() {
  return available && Boolean(session?.ticket);
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchJson(path, { method = "GET", body, timeoutMs = 20000, ticket } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const headers = { Accept: "application/json" };
    if (body) headers["content-type"] = "application/json";
    if (ticket) headers.Authorization = `Bearer ${ticket}`;
    const response = await fetch(`${serverUrl}${path}`, {
      method,
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: controller.signal,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) {
      const error = new Error(data.error || "เซิร์ฟเวอร์สื่อตอบไม่สำเร็จ");
      error.status = response.status;
      throw error;
    }
    return data;
  } catch (error) {
    if (error.name === "AbortError") throw new Error("เซิร์ฟเวอร์สื่อตอบช้าเกินไป");
    throw error;
  } finally {
    clearTimeout(timer);
  }
}

export async function wakeMediaServer({ onStatus, attempts = 10 } = {}) {
  if (!serverUrl) {
    available = false;
    return false;
  }
  if (available) return true;
  if (wakePromise) return wakePromise;
  wakePromise = (async () => {
    onStatus?.("กำลังปลุกเซิร์ฟเวอร์…");
    for (let attempt = 0; attempt < attempts; attempt += 1) {
      try {
        const health = await fetchJson("/health", { timeoutMs: attempt === 0 ? 2500 : 4000 });
        if (health?.ok) {
          available = true;
          return true;
        }
      } catch {
        onStatus?.("กำลังปลุกเซิร์ฟเวอร์…");
      }
      await sleep(Math.min(400 * 1.4 ** attempt, 2000));
    }
    available = false;
    return false;
  })();
  try {
    return await wakePromise;
  } finally {
    wakePromise = null;
  }
}

export async function ensureMediaSession(roomId) {
  if (!serverUrl) throw new Error("ยังไม่ได้ตั้งเซิร์ฟเวอร์สื่อ");
  if (session?.ticket && session.roomId === roomId && session.expiresAt > Date.now() + 30_000) {
    return session;
  }
  const user = await ensureAuth();
  const idToken = await user.getIdToken();
  const data = await fetchJson("/api/session", {
    method: "POST",
    body: { roomId, idToken },
    timeoutMs: 15000,
  });
  session = { ticket: data.ticket, expiresAt: data.expiresAt, roomId, isHost: Boolean(data.isHost) };
  available = true;
  return session;
}

export async function mediaSearch(query, roomId) {
  const current = await ensureMediaSession(roomId);
  const params = new URLSearchParams({ q: query, room: roomId, ticket: current.ticket });
  return fetchJson(`/api/search?${params}`, { ticket: current.ticket, timeoutMs: 25000 });
}

export async function mediaVideo(videoId, roomId) {
  const current = await ensureMediaSession(roomId);
  const params = new URLSearchParams({ v: videoId, room: roomId, ticket: current.ticket });
  return fetchJson(`/api/video?${params}`, { ticket: current.ticket, timeoutMs: 25000 });
}

export async function mediaMatch(videoId, roomId, want, song = {}) {
  const current = await ensureMediaSession(roomId);
  const params = new URLSearchParams({
    v: videoId,
    want,
    room: roomId,
    ticket: current.ticket,
    title: song.title || "",
    duration: String(song.durationSec || 0),
  });
  return fetchJson(`/api/match?${params}`, { ticket: current.ticket, timeoutMs: 30000 });
}

export function mediaStreamUrl(videoId, roomId, ticket, startSec = 0) {
  const params = new URLSearchParams({
    v: videoId,
    room: roomId,
    ticket,
  });
  if (startSec > 0.4) params.set("t", String(startSec));
  return `${serverUrl}/api/stream?${params}`;
}

export function markMediaUnavailable() {
  available = false;
}
