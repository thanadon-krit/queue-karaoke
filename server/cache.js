import { mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { CACHE_DIR, CACHE_MAX_BYTES } from "./config.js";

const VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;

export function assertVideoId(videoId) {
  if (!VIDEO_ID.test(String(videoId || ""))) {
    const error = new Error("รหัสวิดีโอไม่ถูกต้อง");
    error.status = 400;
    throw error;
  }
  return videoId;
}

export function cacheDirFor(videoId) {
  return path.join(CACHE_DIR, assertVideoId(videoId));
}

export function cachePaths(videoId) {
  const dir = cacheDirFor(videoId);
  return {
    dir,
    video: path.join(dir, "video.mp4"),
    instrumental: path.join(dir, "instrumental.m4a"),
    lyrics: path.join(dir, "lyrics.json"),
    meta: path.join(dir, "meta.json"),
    work: path.join(dir, "work"),
  };
}

export async function ensureCacheRoot() {
  await mkdir(CACHE_DIR, { recursive: true });
}

export async function readJson(file, fallback = null) {
  try {
    return JSON.parse(await readFile(file, "utf8"));
  } catch {
    return fallback;
  }
}

export async function writeJson(file, value) {
  await writeFile(file, JSON.stringify(value), "utf8");
}

export async function fileExists(file) {
  try {
    const info = await stat(file);
    return info.isFile() && info.size > 0;
  } catch {
    return false;
  }
}

async function dirSize(dir) {
  let total = 0;
  let mtime = 0;
  const entries = await readdir(dir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      const nested = await dirSize(full);
      total += nested.size;
      mtime = Math.max(mtime, nested.mtime);
    } else {
      const info = await stat(full).catch(() => null);
      if (!info) continue;
      total += info.size;
      mtime = Math.max(mtime, info.mtimeMs);
    }
  }
  return { size: total, mtime };
}

export async function evictCache(keepIds = new Set()) {
  await ensureCacheRoot();
  const entries = await readdir(CACHE_DIR, { withFileTypes: true });
  const items = [];
  let total = 0;
  for (const entry of entries) {
    if (!entry.isDirectory() || !VIDEO_ID.test(entry.name)) continue;
    const info = await dirSize(path.join(CACHE_DIR, entry.name));
    total += info.size;
    items.push({ id: entry.name, ...info });
  }
  if (total <= CACHE_MAX_BYTES) return { total, removed: [] };
  items.sort((a, b) => a.mtime - b.mtime);
  const removed = [];
  for (const item of items) {
    if (total <= CACHE_MAX_BYTES) break;
    if (keepIds.has(item.id)) continue;
    await rm(path.join(CACHE_DIR, item.id), { recursive: true, force: true });
    total -= item.size;
    removed.push(item.id);
  }
  return { total, removed };
}
