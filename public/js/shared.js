export function $(selector, root = document) {
  return root.querySelector(selector);
}

export function roomIdFromPath() {
  const parts = location.pathname.split("/").filter(Boolean);
  return (parts[1] || "").toUpperCase();
}

export function storageKey(kind, roomId) {
  return `kuerong:${kind}:${roomId}`;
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

export async function api(path, { method = "GET", token, body, timeoutMs = 12000 } = {}) {
  const headers = { Accept: "application/json" };
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  let response;
  try {
    response = await fetch(path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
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

export function isNewerRoomState(previousUpdatedAt, nextState) {
  const nextUpdatedAt = Number(nextState?.updatedAt);
  if (!Number.isFinite(nextUpdatedAt)) return true;
  return nextUpdatedAt >= Number(previousUpdatedAt || 0);
}

export function connectRoom(roomId, onState) {
  let closed = false;
  let lastEventAt = Date.now();
  let lastUpdatedAt = 0;
  let pollTimer = null;

  function apply(state) {
    if (!isNewerRoomState(lastUpdatedAt, state)) return;
    if (Number.isFinite(Number(state?.updatedAt))) lastUpdatedAt = Number(state.updatedAt);
    onState(state);
  }

  function stopPolling() {
    if (!pollTimer) return;
    clearInterval(pollTimer);
    pollTimer = null;
  }

  async function poll() {
    if (closed) return;
    try {
      const data = await api(`/api/rooms/${encodeURIComponent(roomId)}`);
      apply(data.room);
    } catch {
      // Keep polling until SSE starts delivering events again.
    }
  }

  function startPolling() {
    if (closed || pollTimer) return;
    poll();
    pollTimer = setInterval(poll, 2500);
  }

  const source = new EventSource(`/api/rooms/${encodeURIComponent(roomId)}/events`);
  function markAlive() {
    lastEventAt = Date.now();
    stopPolling();
  }
  source.addEventListener("state", (event) => {
    markAlive();
    try {
      apply(JSON.parse(event.data));
    } catch {
      // Ignore malformed frames and wait for the next update.
    }
  });
  source.addEventListener("ping", () => {
    markAlive();
  });

  const watchTimer = setInterval(() => {
    if (closed) return;
    if (Date.now() - lastEventAt >= 8000) startPolling();
  }, 1000);

  function close() {
    if (closed) return;
    closed = true;
    stopPolling();
    clearInterval(watchTimer);
    source.close();
  }
  window.addEventListener("pagehide", close);
  source.closeFallback = close;
  return source;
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
  const status = song?.media?.status;
  if (!status || status === "ready") {
    if (song?.karaoke) return "คาราโอเกะ";
    if (song?.media?.instrumental === "ready") return "สลับเสียงร้องได้";
    if (song?.media?.instrumental === "working" || song?.media?.instrumental === "pending") {
      return "กำลังเตรียมดนตรีล้วน";
    }
    return "";
  }
  if (status === "failed") return "เตรียมไม่สำเร็จ";
  if (status === "downloading") return "กำลังเตรียมวิดีโอ";
  return "รอเตรียมเพลง";
}

export function renderQueue(list, queue, { manage = false } = {}) {
  if (!queue.length) {
    list.innerHTML = `<li class="empty">ยังไม่มีเพลงในคิว</li>`;
    return;
  }
  list.innerHTML = queue
    .map((song, index) => {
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
        : "";
      const thumb = songThumb(song);
      return `<li>
        <div class="queue-index">${index + 1}</div>
        <img class="queue-thumb" src="${escapeHtml(thumb)}" alt="" />
        <div>
          <p class="queue-title">${escapeHtml(song.title)}</p>
          <p class="queue-who">จองโดย ${escapeHtml(song.nickname)}${mediaLabel(song) ? ` · ${escapeHtml(mediaLabel(song))}` : ""}</p>
        </div>
        ${actions}
      </li>`;
    })
    .join("");
}

export function footerHtml() {
  return `แนวคิดจากโปรเจกต์ <a href="https://github.com/Tonwalter888/WaterMusic" rel="noopener noreferrer">WaterMusic</a> ของ Tonwalter888 · ค้นหาและดาวน์โหลดด้วย YouTube.js และ yt-dlp · แยกเสียงด้วย python-audio-separator · เนื้อเพลงจาก LRCLIB`;
}
