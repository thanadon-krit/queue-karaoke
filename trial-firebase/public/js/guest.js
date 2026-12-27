import {
  $,
  api,
  footerHtml,
  escapeHtml,
  renderQueue,
  safeImageUrl,
  roomIdFromPath,
  setThumb,
  storageKey,
  extractVideoId,
} from "./shared.js";
import { addSong, ensureAuth, joinRoom, loadRoom, watchRoom, currentUid } from "./rooms.js";

$("#footer").innerHTML = footerHtml();

const roomId = roomIdFromPath();
let guestName = localStorage.getItem(storageKey("guest-name", roomId)) || "";
let latestState = null;
let searching = false;
let lyricsSongId = null;
let lyrics = { status: "missing", synced: [], plain: "" };

function showError(id, message) {
  const el = $(id);
  el.hidden = !message;
  el.textContent = message || "";
}

function queuedVideoIds(state) {
  const ids = new Set();
  if (state?.current?.videoId) ids.add(state.current.videoId);
  for (const song of state?.queue || []) ids.add(song.videoId);
  return ids;
}

function mySongCount(state) {
  const uid = currentUid();
  return (state?.queue || []).filter((song) => song.requestedBy === uid).length;
}

function applyState(state) {
  latestState = state;
  $("#room-label").textContent = `${state.name} · ${state.id}`;
  document.title = `${state.name} · คิวร้อง`;
  $("#limit-label").textContent = `จองได้ ${state.songLimit} เพลงต่อคน`;
  $("#queue-count").textContent = `${state.queue.length} เพลง`;
  $("#my-queue-label").textContent = `คุณจองไว้ในคิว ${mySongCount(state)} เพลง`;
  renderQueue($("#queue"), state.queue, { mineUid: currentUid() });

  if (state.current) {
    $("#now-title").textContent = state.current.title;
    $("#now-meta").textContent = `จองโดย ${state.current.nickname}${state.current.requestedBy === currentUid() ? " · เพลงของคุณ" : ""}`;
    setThumb($("#now-thumb"), state.current);
    loadLyrics(state.current);
  } else {
    $("#now-title").textContent = "ยังไม่มีเพลง";
    $("#now-meta").textContent = "";
    setThumb($("#now-thumb"), null);
    loadLyrics(null);
  }

  const notice = $("#guest-notice");
  if (!state.accepting) {
    notice.hidden = false;
    notice.textContent = "ห้องนี้หยุดรับเพลงชั่วคราว";
  } else if (state.notice) {
    notice.hidden = false;
    notice.textContent = state.notice;
  } else {
    notice.hidden = true;
  }

  $("#search-form").querySelector("button[type=submit]").disabled = !state.accepting || searching;
  markAddedButtons();
  renderLyrics();
}

function enterRoomUi() {
  $("#join-panel").hidden = true;
  $("#room-panel").hidden = false;
  $("#queue-panel").hidden = false;
  $("#add-panel").hidden = false;
  $("#guest-name").textContent = guestName;
}

function renderResults(results) {
  const list = $("#results");
  if (!results.length) {
    list.innerHTML = `<li class="empty">ไม่พบคาราโอเกะ ลองเปลี่ยนคำค้น ระบบจะไม่แสดงคลิปที่มีเสียงร้องต้นฉบับ</li>`;
    return;
  }
  const taken = queuedVideoIds(latestState);
  list.innerHTML = results
    .map((item) => {
      const added = taken.has(item.videoId);
      return `<li>
        <img src="${escapeHtml(safeImageUrl(item.thumbnail, item.videoId))}" alt="" />
        <div>
          <p class="queue-title">${escapeHtml(item.title)}</p>
          <p class="queue-who">${escapeHtml(item.author || "YouTube")}${item.durationSec ? ` · ${Math.floor(item.durationSec / 60)}:${String(item.durationSec % 60).padStart(2, "0")}` : ""} · คาราโอเกะ</p>
          ${item.tooLong ? `<p class="error">คลิปนี้ยาวเกิน 12 นาที จึงไม่รับเข้าคิว</p>` : ""}
        </div>
        <button class="btn${added ? " btn-added" : ""}" type="button" data-add="${escapeHtml(item.videoId)}" data-title="${encodeURIComponent(item.title)}" data-duration="${item.durationSec || 0}" data-author="${encodeURIComponent(item.author || "")}" data-thumb="${encodeURIComponent(item.thumbnail || "")}" ${item.tooLong || added ? "disabled" : ""}>${added ? "เพิ่มแล้ว" : "เพิ่ม"}</button>
      </li>`;
    })
    .join("");
}

function markAddedButtons() {
  const taken = queuedVideoIds(latestState);
  for (const button of document.querySelectorAll("[data-add]")) {
    const added = taken.has(button.dataset.add);
    button.disabled = added || Boolean(latestState && !latestState.accepting);
    button.textContent = added ? "เพิ่มแล้ว" : "เพิ่ม";
    button.classList.toggle("btn-added", added);
  }
}

async function loadLyrics(song) {
  if (!song) {
    lyricsSongId = null;
    lyrics = { status: "missing", synced: [], plain: "" };
    renderLyrics();
    return;
  }
  if (lyricsSongId === song.id) return;
  lyricsSongId = song.id;
  $("#guest-lyric-now").textContent = "กำลังหาเนื้อเพลง";
  $("#guest-lyric-fallback").textContent = "";
  try {
    lyrics = await api(
      `/api/lyrics?title=${encodeURIComponent(song.title)}&author=${encodeURIComponent(song.author || "")}&duration=${song.durationSec || 0}`,
    );
  } catch {
    lyrics = { status: "missing", synced: [], plain: "" };
  }
  renderLyrics();
}

function playbackTime(state) {
  const playback = state?.playback;
  if (!playback || playback.songId !== state.current?.id) return 0;
  const base = Number(playback.currentTime) || 0;
  if (!playback.playing) return base;
  return base + Math.max(0, (Date.now() - Number(playback.updatedAt || Date.now())) / 1000);
}

function renderLyrics() {
  const nowEl = $("#guest-lyric-now");
  const fallback = $("#guest-lyric-fallback");
  const plain = $("#guest-lyric-plain");
  if (!latestState?.current) {
    nowEl.textContent = "ยังไม่มีเพลงที่กำลังเล่น";
    fallback.textContent = "";
    plain.hidden = true;
    return;
  }
  if (lyrics.synced?.length) {
    const t = playbackTime(latestState);
    let index = lyrics.synced.findIndex((line, i) => {
      const next = lyrics.synced[i + 1];
      return t >= line.time && (!next || t < next.time);
    });
    if (index < 0) index = 0;
    nowEl.textContent = lyrics.synced[index]?.text || "";
    fallback.textContent = "เนื้อเพลงซิงก์ตามจอหลัก";
    plain.hidden = true;
    return;
  }
  if (lyrics.plain) {
    nowEl.textContent = "มีเนื้อเพลงแบบไม่ซิงก์";
    fallback.textContent = "คลิปคาราโอเกะมักมีเนื้อเพลงในวิดีโออยู่แล้ว";
    plain.hidden = false;
    plain.textContent = lyrics.plain;
    return;
  }
  nowEl.textContent = "ยังไม่มีเนื้อเพลงซิงก์ของเพลงนี้";
  fallback.textContent = "ถ้าคลิปคาราโอเกะมีเนื้อเพลงในวิดีโอ ให้ดูที่จอหลักได้ตามปกติ";
  plain.hidden = true;
}

async function queueSong(meta) {
  showError("#add-error", "");
  $("#add-ok").hidden = true;
  try {
    if (!meta.karaoke) throw new Error("รับเฉพาะคลิปคาราโอเกะ");
    if (meta.durationSec > 12 * 60) {
      throw new Error("คลิปนี้ยาวเกิน 12 นาที จึงไม่รับเข้าคิว");
    }
    await addSong(roomId, meta);
    $("#add-ok").hidden = false;
    $("#add-ok").textContent = "เพิ่มเพลงเข้าคิวแล้ว";
    markAddedButtons();
  } catch (error) {
    showError("#add-error", error.message);
  }
}

async function boot() {
  await ensureAuth();
  const room = await loadRoom(roomId);
  applyState(room);
  $("#join-lead").textContent = `ห้อง ${room.name} · ใส่ชื่อเล่น เพื่อให้รู้ว่าเพลงไหนใครจอง`;
  const uid = currentUid();
  if (room.guests[uid]) {
    guestName = room.guests[uid].nickname;
    localStorage.setItem(storageKey("guest-name", roomId), guestName);
    enterRoomUi();
  }
  watchRoom(roomId, applyState, (error) => {
    $("#room-label").textContent = error.message;
  });
}

boot().catch((error) => {
  $("#room-label").textContent = error.message;
  $("#join-lead").textContent = error.message;
});

$("#join-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showError("#join-error", "");
  try {
    const guest = await joinRoom(roomId, $("#nickname").value);
    guestName = guest.nickname;
    localStorage.setItem(storageKey("guest-name", roomId), guestName);
    enterRoomUi();
  } catch (error) {
    showError("#join-error", error.message);
  }
});

$("#search-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showError("#search-error", "");
  const query = $("#song-query").value.trim();
  if (query.length < 2) {
    showError("#search-error", "พิมพ์ชื่อเพลงอย่างน้อย 2 ตัวอักษร");
    return;
  }
  searching = true;
  if (latestState) applyState(latestState);
  try {
    const data = await api(`/api/search?q=${encodeURIComponent(query)}`);
    renderResults(data.results || []);
  } catch (error) {
    showError("#search-error", error.message);
  } finally {
    searching = false;
    if (latestState) applyState(latestState);
  }
});

$("#results").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-add]");
  if (!button || button.disabled) return;
  button.disabled = true;
  await queueSong({
    videoId: button.dataset.add,
    title: decodeURIComponent(button.dataset.title || ""),
    durationSec: Number(button.dataset.duration || 0),
    author: decodeURIComponent(button.dataset.author || ""),
    thumbnail: decodeURIComponent(button.dataset.thumb || ""),
    karaoke: true,
  });
  markAddedButtons();
});

$("#add-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const url = $("#song-url").value.trim();
  const videoId = extractVideoId(url);
  if (!videoId) {
    showError("#add-error", "วางลิงก์คาราโอเกะจาก YouTube");
    return;
  }
  try {
    const meta = await api(`/api/video?v=${encodeURIComponent(videoId)}`);
    await queueSong(meta);
    $("#song-url").value = "";
  } catch (error) {
    showError("#add-error", error.message);
  }
});

setInterval(() => {
  if (latestState?.current) renderLyrics();
}, 400);
