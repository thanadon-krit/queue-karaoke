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
let karaokeOnly = false;
let searching = false;
let latestSearch = null;

function showError(id, message) {
  const el = $(id);
  el.hidden = !message;
  el.textContent = message || "";
}

function applyState(state) {
  latestState = state;
  $("#room-label").textContent = `${state.name} · ${state.id}`;
  document.title = `${state.name} · คิวร้อง`;
  $("#limit-label").textContent = `จองได้ ${state.songLimit} เพลงต่อคน`;
  $("#queue-count").textContent = `${state.queue.length} เพลง`;
  renderQueue($("#queue"), state.queue);

  if (state.current) {
    $("#now-title").textContent = state.current.title;
    $("#now-meta").textContent = `จองโดย ${state.current.nickname}`;
    setThumb($("#now-thumb"), state.current);
  } else {
    $("#now-title").textContent = "ยังไม่มีเพลง";
    $("#now-meta").textContent = "";
    setThumb($("#now-thumb"), null);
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
}

function enterRoomUi() {
  $("#join-panel").hidden = true;
  $("#room-panel").hidden = false;
  $("#add-panel").hidden = false;
  $("#queue-panel").hidden = false;
  $("#guest-name").textContent = guestName;
}

function renderResults(results, { hiddenCount = 0, showingAll = false } = {}) {
  const list = $("#results");
  const more = $("#show-all-results");
  more.hidden = showingAll || hiddenCount < 1;
  more.textContent = hiddenCount > 0 ? `ดูผลทั้งหมด (${hiddenCount} รายการที่ซ่อน)` : "ดูผลทั้งหมด";
  if (!results.length) {
    list.innerHTML = `<li class="empty">ไม่พบเพลง ลองเปลี่ยนคำค้นหรือปิดตัวกรองคาราโอเกะ</li>`;
    return;
  }
  list.innerHTML = results
    .map(
      (item) => `<li>
        <img src="${escapeHtml(safeImageUrl(item.thumbnail, item.videoId))}" alt="" />
        <div>
          <p class="queue-title">${escapeHtml(item.title)}</p>
          <p class="queue-who">${escapeHtml(item.author || "YouTube")}${item.durationSec ? ` · ${Math.floor(item.durationSec / 60)}:${String(item.durationSec % 60).padStart(2, "0")}` : ""}${item.karaoke ? " · คาราโอเกะ" : ""}</p>
          ${item.tooLong ? `<p class="error">คลิปนี้ยาวเกิน 12 นาที จึงไม่รับเข้าคิว</p>` : ""}
        </div>
        <button class="btn" type="button" data-add="${escapeHtml(item.videoId)}" data-title="${encodeURIComponent(item.title)}" data-duration="${item.durationSec || 0}" data-author="${encodeURIComponent(item.author || "")}" data-thumb="${encodeURIComponent(item.thumbnail || "")}" data-karaoke="${item.karaoke ? "1" : "0"}" ${item.tooLong ? "disabled" : ""}>เพิ่ม</button>
      </li>`,
    )
    .join("");
}

async function queueSong(meta) {
  showError("#add-error", "");
  $("#add-ok").hidden = true;
  try {
    if (meta.durationSec > 12 * 60) {
      throw new Error("คลิปนี้ยาวเกิน 12 นาที จึงไม่รับเข้าคิว");
    }
    await addSong(roomId, meta);
    $("#add-ok").hidden = false;
    $("#add-ok").textContent = "เพิ่มเพลงเข้าคิวแล้ว";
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

$("#filter-all").addEventListener("click", () => {
  karaokeOnly = false;
  $("#filter-all").classList.add("active");
  $("#filter-karaoke").classList.remove("active");
});

$("#filter-karaoke").addEventListener("click", () => {
  karaokeOnly = true;
  $("#filter-karaoke").classList.add("active");
  $("#filter-all").classList.remove("active");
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
    const data = await api(
      `/api/search?q=${encodeURIComponent(query)}&karaoke=${karaokeOnly ? "1" : "0"}`,
    );
    latestSearch = data;
    renderResults(data.results || [], { hiddenCount: data.hiddenCount || 0 });
  } catch (error) {
    showError("#search-error", error.message);
  } finally {
    searching = false;
    if (latestState) applyState(latestState);
  }
});

$("#show-all-results").addEventListener("click", () => {
  if (!latestSearch) return;
  renderResults(latestSearch.allResults || latestSearch.results || [], { showingAll: true });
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
    karaoke: button.dataset.karaoke === "1",
  });
  button.disabled = latestState ? !latestState.accepting : false;
});

$("#add-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const url = $("#song-url").value.trim();
  const videoId = extractVideoId(url);
  if (!videoId) {
    showError("#add-error", "เลือกเพลงจากผลค้นหา หรือวางลิงก์ YouTube");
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
