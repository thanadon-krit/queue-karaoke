const VIDEO_ID = /^[a-zA-Z0-9_-]{11}$/;

export function isYoutubeVideoId(value) {
  return VIDEO_ID.test(String(value || ""));
}

export function extractVideoId(input) {
  if (typeof input !== "string") return null;
  const raw = input.trim();
  if (!raw) return null;
  if (VIDEO_ID.test(raw)) return raw;

  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }

  const host = url.hostname.replace(/^www\./i, "").replace(/^m\./i, "").toLowerCase();
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] || "";
    return VIDEO_ID.test(id) ? id : null;
  }

  if (host === "youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
    const fromQuery = url.searchParams.get("v");
    if (fromQuery && VIDEO_ID.test(fromQuery)) return fromQuery;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length >= 2 && ["embed", "shorts", "live", "v", "e"].includes(parts[0]) && VIDEO_ID.test(parts[1])) {
      return parts[1];
    }
  }

  return null;
}

export async function fetchVideoMeta(videoId) {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}`;
  const oembedUrl = `https://www.youtube.com/oembed?url=${encodeURIComponent(watchUrl)}&format=json`;
  const fallback = {
    videoId,
    title: "วิดีโอ YouTube",
    thumbnail: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
    author: "",
  };

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(oembedUrl, {
      signal: controller.signal,
      headers: { Accept: "application/json" },
    });
    if (!response.ok) return fallback;
    const data = await response.json();
    return {
      videoId,
      title: String(data.title || fallback.title).slice(0, 200),
      thumbnail: typeof data.thumbnail_url === "string" ? data.thumbnail_url : fallback.thumbnail,
      author: typeof data.author_name === "string" ? data.author_name.slice(0, 120) : "",
    };
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}
