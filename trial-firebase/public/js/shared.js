export function $(selector, root = document) {
  return root.querySelector(selector);
}

export function roomIdFromPath() {
  const parts = location.pathname.split("/").filter(Boolean);
  return (parts[1] || "").toUpperCase();
}

export function storageKey(kind, roomId) {
  return `kuerong-trial:${kind}:${roomId}`;
}

export function safeImageUrl(url, videoId) {
  const fallback = videoId ? `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg` : "";
  if (!url) return fallback;
  try {
    const parsed = new URL(url, location.origin);
    const host = parsed.hostname.replace(/^www\./, "").toLowerCase();
    if (parsed.protocol === "https:" && (host === "i.ytimg.com" || host === "img.youtube.com")) {
      return parsed.toString();
    }
  } catch {
    // Use the known YouTube thumbnail when the source is not allowed.
  }
  return fallback;
}

export async function api(path, { timeoutMs = 15000 } = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(path, {
      headers: { Accept: "application/json" },
      signal: controller.signal,
    });
  } catch (error) {
    const wrapped = new Error(error.name === "AbortError" ? "เซิร์ฟเวอร์ตอบช้าเกินไป" : "เชื่อมต่อไม่สำเร็จ");
    wrapped.status = 0;
    throw wrapped;
  } finally {
    clearTimeout(timer);
  }
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const error = new Error(data.error || "ทำรายการไม่สำเร็จ");
    error.status = response.status;
    throw error;
  }
  return data;
}

export function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

export function songThumb(song) {
  if (song?.thumbnail) return song.thumbnail;
  if (song?.videoId) return `https://i.ytimg.com/vi/${song.videoId}/hqdefault.jpg`;
  return "";
}

export function setThumb(img, song) {
  if (!img) return;
  const src = songThumb(song);
  if (!src) {
    img.removeAttribute("src");
    img.alt = "";
    img.hidden = true;
    img.classList.add("is-empty");
    return;
  }
  img.hidden = false;
  img.src = src;
  img.alt = song.title || "";
  img.classList.remove("is-empty");
}

export function mediaLabel(song) {
  if (song?.karaoke) return "คาราโอเกะ";
  return "";
}

export function renderQueue(list, queue, { manage = false, mineUid = "", removeMine = false } = {}) {
  if (!queue.length) {
    list.innerHTML = `<li class="empty">ยังไม่มีเพลงในคิว</li>`;
    return;
  }
  list.innerHTML = queue
    .map((song, index) => {
      const mine = Boolean(mineUid && song.requestedBy === mineUid);
      const actions = manage
        ? `<div class="queue-actions">
            <button class="icon-btn" data-move="up" data-id="${song.id}" ${index === 0 ? "disabled" : ""} aria-label="เลื่อนขึ้น">
              <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 14l6-6 6 6"/></svg>
            </button>
            <button class="icon-btn" data-move="down" data-id="${song.id}" ${index === queue.length - 1 ? "disabled" : ""} aria-label="เลื่อนลง">
              <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 10l6 6 6-6"/></svg>
            </button>
            <button class="icon-btn" data-remove="${song.id}" aria-label="ลบออกจากคิว">
              <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 6l12 12M18 6L6 18"/></svg>
            </button>
          </div>`
        : removeMine && mine
          ? `<div class="queue-actions">
            <button class="icon-btn" data-remove-own="${song.id}" aria-label="ลบเพลงของฉันออกจากคิว">
              <svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><path d="M6 6l12 12M18 6L6 18"/></svg>
            </button>
          </div>`
          : "";
      const thumb = songThumb(song);
      return `<li>
        <div class="queue-index">${index + 1}</div>
        <img class="queue-thumb" src="${escapeHtml(thumb)}" alt="" />
        <div>
          <p class="queue-title">${escapeHtml(song.title)}</p>
          <p class="queue-who">จองโดย ${escapeHtml(song.nickname)}${mineUid && song.requestedBy === mineUid ? " · เพลงของคุณ" : ""}${mediaLabel(song) ? ` · ${escapeHtml(mediaLabel(song))}` : ""}</p>
        </div>
        ${actions}
      </li>`;
    })
    .join("");
}

export function footerHtml() {
  return `แนวคิดจากโปรเจกต์ <a href="https://github.com/Tonwalter888/WaterMusic" rel="noopener noreferrer">WaterMusic</a> ของ Tonwalter888 · รุ่นทดลองเล่นผ่านตัวเล่น YouTube ซึ่งอาจมีโฆษณา · ค้นหาผ่านฟังก์ชันของเว็บโดยไม่เปิดเผยคีย์`;
}

export function extractVideoId(input) {
  if (typeof input !== "string") return null;
  const raw = input.trim();
  const videoId = /^[a-zA-Z0-9_-]{11}$/;
  if (videoId.test(raw)) return raw;
  let url;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  const host = url.hostname.replace(/^www\./i, "").replace(/^m\./i, "").toLowerCase();
  if (host === "youtu.be") {
    const id = url.pathname.split("/").filter(Boolean)[0] || "";
    return videoId.test(id) ? id : null;
  }
  if (host === "youtube.com" || host === "music.youtube.com" || host === "youtube-nocookie.com") {
    const fromQuery = url.searchParams.get("v");
    if (fromQuery && videoId.test(fromQuery)) return fromQuery;
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts.length >= 2 && ["embed", "shorts", "live", "v", "e"].includes(parts[0]) && videoId.test(parts[1])) {
      return parts[1];
    }
  }
  return null;
}
