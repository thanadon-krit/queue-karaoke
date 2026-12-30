import { randomBytes } from "node:crypto";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export const ROOT = path.join(__dirname, "..");
export const PUBLIC_DIR = path.join(ROOT, "public");
export const DATA_DIR = process.env.DATA_DIR || path.join(ROOT, "data");
export const CACHE_DIR = path.join(DATA_DIR, "cache");
export const MODEL_DIR = process.env.AUDIO_SEPARATOR_MODEL_DIR || path.join(DATA_DIR, "models");
export const ROOMS_FILE = path.join(DATA_DIR, "rooms.json");
export const OWNER_CODE_FILE = path.join(DATA_DIR, "owner-access-code");

export const PORT = Number(process.env.PORT || 3000);
export const HOST = process.env.HOST || "0.0.0.0";
export const CACHE_MAX_BYTES = Number(process.env.CACHE_MAX_BYTES || 4 * 1024 * 1024 * 1024);
export const MAX_DURATION_SEC = Number(process.env.MAX_DURATION_SEC || 12 * 60);
export const MAX_HEIGHT = Number(process.env.MAX_VIDEO_HEIGHT || 720);
export const SEPARATOR_MODEL = process.env.SEPARATOR_MODEL || "UVR-MDX-NET-Inst_HQ_3.onnx";
export const YTDLP_BIN = process.env.YTDLP_BIN || "yt-dlp";
export const FFMPEG_BIN = process.env.FFMPEG_BIN || "ffmpeg";
export const FFPROBE_BIN = process.env.FFPROBE_BIN || "ffprobe";
export const SEPARATOR_BIN = process.env.SEPARATOR_BIN || "audio-separator";
export const YTDLP_PROXY = process.env.YTDLP_PROXY || "";
export const YTDLP_COOKIES = process.env.YTDLP_COOKIES || "";
export const USER_AGENT = "KueRong/1.1 (https://github.com/thanadon-krit/queue-karaoke)";

function randomCode() {
  const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
  const bytes = randomBytes(10);
  let out = "";
  for (const byte of bytes) out += alphabet[byte % alphabet.length];
  return `${out.slice(0, 5)}-${out.slice(5)}`;
}

export async function loadOwnerAccessCode() {
  const fromEnv = (process.env.OWNER_ACCESS_CODE || "").trim();
  if (fromEnv) return fromEnv;
  await mkdir(DATA_DIR, { recursive: true });
  try {
    const existing = (await readFile(OWNER_CODE_FILE, "utf8")).trim();
    if (existing) return existing;
  } catch (error) {
    if (error.code !== "ENOENT") throw error;
  }
  const generated = randomCode();
  await writeFile(OWNER_CODE_FILE, `${generated}\n`, { encoding: "utf8", mode: 0o600 });
  console.log(`สร้างรหัสเจ้าของใหม่แล้ว ดูได้ที่ ${OWNER_CODE_FILE}`);
  return generated;
}
