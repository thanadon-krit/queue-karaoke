import { createHmac, createPublicKey, createVerify, timingSafeEqual } from "node:crypto";
import { config } from "./config.js";

const CERT_URL =
  "https://www.googleapis.com/robot/v1/metadata/x509/securetoken@system.gserviceaccount.com";

let certCache = { at: 0, keys: {} };

function b64urlJson(part) {
  const padded = part.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((part.length + 3) % 4);
  return JSON.parse(Buffer.from(padded, "base64").toString("utf8"));
}

function decodeJwt(token) {
  const parts = String(token || "").split(".");
  if (parts.length !== 3) throw new Error("โทเคนไม่ถูกต้อง");
  return {
    header: b64urlJson(parts[0]),
    payload: b64urlJson(parts[1]),
    signingInput: `${parts[0]}.${parts[1]}`,
    signature: parts[2],
  };
}

async function googleCerts() {
  if (Date.now() - certCache.at < 60 * 60 * 1000 && Object.keys(certCache.keys).length) {
    return certCache.keys;
  }
  const response = await fetch(CERT_URL);
  if (!response.ok) throw new Error("ตรวจโทเคนไม่สำเร็จ");
  certCache = { at: Date.now(), keys: await response.json() };
  return certCache.keys;
}

function verifyRs256(signingInput, signature, pem) {
  const verifier = createVerify("RSA-SHA256");
  verifier.update(signingInput);
  verifier.end();
  const sig = Buffer.from(signature.replace(/-/g, "+").replace(/_/g, "/"), "base64");
  const key = createPublicKey(pem);
  return verifier.verify(key, sig);
}

export async function verifyFirebaseIdToken(idToken) {
  if (!idToken) throw new Error("ต้องเข้าสู่ระบบก่อน");
  const jwt = decodeJwt(idToken);
  const now = Math.floor(Date.now() / 1000);
  if (jwt.payload.exp && jwt.payload.exp < now - 30) throw new Error("โทเคนหมดอายุ");
  if (jwt.payload.aud !== config.firebaseProjectId) throw new Error("โทเคนไม่ตรงโปรเจกต์");
  if (!config.firebaseUseEmulator) {
    const iss = `https://securetoken.google.com/${config.firebaseProjectId}`;
    if (jwt.payload.iss !== iss) throw new Error("โทเคนไม่ถูกต้อง");
    const certs = await googleCerts();
    const pem = certs[jwt.header.kid];
    if (!pem || !verifyRs256(jwt.signingInput, jwt.signature, pem)) {
      throw new Error("โทเคนไม่ถูกต้อง");
    }
  }
  const uid = jwt.payload.user_id || jwt.payload.sub;
  if (!uid) throw new Error("โทเคนไม่ถูกต้อง");
  return { uid, idToken };
}

function databaseUrl(path, idToken) {
  const raw = config.firebaseDatabaseUrl;
  const url = new URL(raw.includes("://") ? raw : `https://${raw}`);
  url.pathname = `/${path}.json`;
  if (idToken) url.searchParams.set("auth", idToken);
  if (config.firebaseUseEmulator && !url.searchParams.get("ns")) {
    url.searchParams.set("ns", config.firebaseProjectId);
  }
  return url.toString();
}

export async function loadRoomForUser(roomId, idToken, uid) {
  if (!/^[A-Z0-9]{6}$/.test(roomId)) throw new Error("รหัสห้องไม่ถูกต้อง");
  const response = await fetch(databaseUrl(`rooms/${roomId}`, idToken), {
    headers: config.firebaseUseEmulator ? { Authorization: `Bearer ${idToken}` } : {},
  });
  if (!response.ok) throw new Error("อ่านห้องไม่สำเร็จ");
  const room = await response.json();
  if (!room || typeof room !== "object") throw new Error("ไม่พบห้องนี้");
  const isHost = room.hostUid === uid;
  const isGuest = Boolean(room.guests && room.guests[uid]);
  if (!isHost && !isGuest) throw new Error("ต้องเป็นเจ้าของห้องหรือผู้ที่เข้าห้องแล้ว");
  return { room, isHost, isGuest };
}

function sign(value) {
  return createHmac("sha256", config.mediaSecret).update(value).digest("base64url");
}

export function issueTicket({ roomId, uid, isHost }) {
  const exp = Date.now() + config.ticketTtlMs;
  const payload = `${roomId}.${uid}.${isHost ? "1" : "0"}.${exp}`;
  return { ticket: `${payload}.${sign(payload)}`, expiresAt: exp };
}

export function readTicket(ticket) {
  const raw = String(ticket || "");
  const parts = raw.split(".");
  if (parts.length !== 5) throw new Error("ตั๋วเข้าถึงไม่ถูกต้อง");
  const [roomId, uid, hostFlag, expText, mac] = parts;
  const payload = `${roomId}.${uid}.${hostFlag}.${expText}`;
  const expected = sign(payload);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) throw new Error("ตั๋วเข้าถึงไม่ถูกต้อง");
  const exp = Number(expText);
  if (!Number.isFinite(exp) || exp < Date.now()) throw new Error("ตั๋วเข้าถึงหมดอายุ");
  if (!/^[A-Z0-9]{6}$/.test(roomId) || !uid) throw new Error("ตั๋วเข้าถึงไม่ถูกต้อง");
  return { roomId, uid, isHost: hostFlag === "1", exp };
}

export function ticketFromRequest(req, url) {
  const header = String(req.headers.authorization || "");
  if (header.toLowerCase().startsWith("bearer ")) return header.slice(7).trim();
  return url.searchParams.get("ticket") || "";
}
