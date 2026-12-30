const VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

export function isVideoId(value) {
  return typeof value === "string" && VIDEO_ID.test(value);
}

export function extractVideoId(input) {
  if (typeof input !== "string") return null;
  const raw = input.trim();
  if (isVideoId(raw)) return raw;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./i, "").toLowerCase();
  if (!YOUTUBE_HOSTS.has(url.hostname.toLowerCase()) && !YOUTUBE_HOSTS.has(host) && host !== "youtu.be") {
    return null;
  }
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] || "";
    return isVideoId(id) ? id : null;
  }
  const fromQuery = url.searchParams.get("v");
  if (fromQuery && isVideoId(fromQuery)) return fromQuery;
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts.length >= 2 && ["embed", "shorts", "live", "v", "e"].includes(parts[0]) && isVideoId(parts[1])) {
    return parts[1];
  }
  return null;
}

export function youtubeWatchUrl(videoId) {
  if (!isVideoId(videoId)) throw new Error("รหัสคลิปไม่ถูกต้อง");
  return `https://www.youtube.com/watch?v=${videoId}`;
}

export function isAllowedMediaHost(hostname) {
  const host = String(hostname || "")
    .replace(/^www\./, "")
    .toLowerCase();
  return (
    host === "googlevideo.com" ||
    host.endsWith(".googlevideo.com") ||
    host === "youtube.com" ||
    host.endsWith(".youtube.com") ||
    host === "ytimg.com" ||
    host.endsWith(".ytimg.com") ||
    host === "ggpht.com" ||
    host.endsWith(".ggpht.com")
  );
}

export function assertAllowedMediaUrl(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("ลิงก์สื่อไม่ถูกต้อง");
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    throw new Error("ลิงก์สื่อไม่ถูกต้อง");
  }
  if (!isAllowedMediaHost(url.hostname)) {
    throw new Error("อนุญาตเฉพาะสื่อจาก YouTube");
  }
  return url;
}
