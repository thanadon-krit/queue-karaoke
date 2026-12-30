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
import { mediaSearch, mediaServerConfigured, mediaVideo, wakeMediaServer } from "./media.js";
import {
  isFavorite,
  libraryAddLabel,
  listFavorites,
  listHistory,
  pickRecommendations,
  recommendationNote,
  recommendationSeeds,
  rememberHistory,
  removeFavorite,
  removeHistory,
  toggleFavorite,
} from "./library.js";

$("#footer").innerHTML = footerHtml();

const roomId = roomIdFromPath();
let guestName = localStorage.getItem(storageKey("guest-name", roomId)) || "";
let latestState = null;
let searching = false;
let lyricsSongId = null;
let lyrics = { status: "missing", synced: [], plain: "" };
let recommendationsLoaded = false;
let recommendationPool = [];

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
  renderLibrary();
  renderRecommendations();
}

function blockedRecommendationContext() {
  const songs = [latestState?.current, ...(latestState?.queue || []), ...listFavorites(), ...listHistory()].filter(Boolean);
  return {
    blockedTitles: songs.map((song) => song.title),
    blockedVideoIds: songs.map((song) => song.videoId),
  };
}

function renderRecommendations() {
  const list = $("#recommend-results");
  if (!list) return;
  renderSongList(list, pickRecommendations(recommendationPool, { ...blockedRecommendationContext(), limit: 6 }), {
    empty: "ยังหาเพลงแนะนำไม่เจอ",
  });
}

function enterRoomUi() {
  $("#join-panel").hidden = true;
  $("#room-panel").hidden = false;
  $("#queue-panel").hidden = false;
  $("#add-panel").hidden = false;
  $("#library-panel").hidden = false;
  $("#guest-name").textContent = guestName;
  renderLibrary();
  loadRecommendations();
}

function songFromButton(button) {
  return {
    videoId: button.dataset.add || button.dataset.fav || button.dataset.readd,
    title: decodeURIComponent(button.dataset.title || ""),
    durationSec: Number(button.dataset.duration || 0),
    author: decodeURIComponent(button.dataset.author || ""),
    thumbnail: decodeURIComponent(button.dataset.thumb || ""),
    karaoke: true,
  };
}

function renderSongList(list, songs, { empty, removable } = {}) {
  if (!songs.length) {
    list.innerHTML = `<li class="empty">${empty}</li>`;
    return;
  }
  const taken = queuedVideoIds(latestState);
  list.innerHTML = songs
    .map((item) => {
      const added = taken.has(item.videoId);
      return `<li>
        <img src="${escapeHtml(safeImageUrl(item.thumbnail, item.videoId))}" alt="" />
        <div>
          <p class="queue-title">${escapeHtml(item.title)}</p>
          <p class="queue-who">${escapeHtml(item.author || "YouTube")} · คาราโอเกะ</p>
        </div>
        <div class="result-actions">
          <button class="btn${added ? " btn-added" : ""}" type="button" data-readd="${escapeHtml(item.videoId)}" data-title="${encodeURIComponent(item.title)}" data-duration="${item.durationSec || 0}" data-author="${encodeURIComponent(item.author || "")}" data-thumb="${encodeURIComponent(item.thumbnail || "")}" ${added ? "disabled" : ""}>${libraryAddLabel(item.videoId, added)}</button>
          ${removable ? `<button class="btn btn-secondary" type="button" data-remove-lib="${escapeHtml(item.videoId)}" data-lib="${removable}">ลบ</button>` : ""}
        </div>
      </li>`;
    })
    .join("");
}

function renderLibrary() {
  const note = $("#recommend-note");
  if (note && recommendationsLoaded) {
    note.textContent = recommendationNote();
  }
  renderSongList($("#favorite-results"), listFavorites(), {
    empty: "ยังไม่มีเพลงโปรด",
    removable: "favorite",
  });
  renderSongList($("#history-results"), listHistory(), {
    empty: "ยังไม่มีประวัติในเครื่องนี้",
    removable: "history",
  });
}

async function searchKaraoke(query) {
  if (mediaServerConfigured()) {
    try {
      const awake = await wakeMediaServer({
        onStatus: (text) => {
          const el = $("#guest-server-status");
          el.hidden = false;
          el.textContent = text;
        },
      });
      if (awake) {
        const data = await mediaSearch(query, roomId);
        const status = $("#guest-server-status");
        status.hidden = false;
        status.textContent = "ค้นผ่านเซิร์ฟเวอร์สื่อแล้ว";
        return data;
      }
      const status = $("#guest-server-status");
      status.hidden = false;
      status.textContent = "เซิร์ฟเวอร์สื่อไม่พร้อม จึงค้นผ่านเว็บตามเดิม";
    } catch {
      const status = $("#guest-server-status");
      status.hidden = false;
      status.textContent = "เซิร์ฟเวอร์สื่อใช้ค้นไม่ได้ จึงค้นผ่านเว็บตามเดิม";
    }
  }
  return api(`/api/search?q=${encodeURIComponent(query)}`);
}

async function loadRecommendations() {
  if (recommendationsLoaded) return;
  recommendationsLoaded = true;
  const note = $("#recommend-note");
  const list = $("#recommend-results");
  const seeds = recommendationSeeds();
  note.textContent = recommendationNote();
  const songs = [];
  for (const seed of seeds) {
    try {
      const data = await searchKaraoke(seed.query);
      const next = pickRecommendations(data.results || [], {
        blockedTitles: [...blockedRecommendationContext().blockedTitles, ...songs.map((song) => song.title)],
        blockedVideoIds: [...blockedRecommendationContext().blockedVideoIds, ...songs.map((song) => song.videoId)],
        limit: 1,
      });
      songs.push(...next);
    } catch {
      // Keep recommendations optional if search is unavailable.
    }
    if (songs.length >= 6) break;
  }
  recommendationPool = songs;
  renderRecommendations();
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
        <div class="result-actions">
          <button class="btn${added ? " btn-added" : ""}" type="button" data-add="${escapeHtml(item.videoId)}" data-title="${encodeURIComponent(item.title)}" data-duration="${item.durationSec || 0}" data-author="${encodeURIComponent(item.author || "")}" data-thumb="${encodeURIComponent(item.thumbnail || "")}" ${item.tooLong || added ? "disabled" : ""}>${added ? "เพิ่มแล้ว" : "เพิ่ม"}</button>
          <button class="btn btn-secondary" type="button" data-fav="${escapeHtml(item.videoId)}" data-title="${encodeURIComponent(item.title)}" data-duration="${item.durationSec || 0}" data-author="${encodeURIComponent(item.author || "")}" data-thumb="${encodeURIComponent(item.thumbnail || "")}">${isFavorite(item.videoId) ? "เลิกโปรด" : "เพลงโปรด"}</button>
        </div>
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
    rememberHistory(meta);
    $("#add-ok").hidden = false;
    $("#add-ok").textContent = `เพิ่มแล้ว · ${meta.title}`;
    markAddedButtons();
    renderLibrary();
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
    const data = await searchKaraoke(query);
    renderResults(data.results || []);
  } catch (error) {
    showError("#search-error", error.message);
  } finally {
    searching = false;
    if (latestState) applyState(latestState);
  }
});

async function handleLibraryClick(event) {
  const fav = event.target.closest("[data-fav]");
  const readd = event.target.closest("[data-readd]");
  const remove = event.target.closest("[data-remove-lib]");
  if (fav) {
    toggleFavorite(songFromButton(fav));
    fav.textContent = isFavorite(fav.dataset.fav) ? "เลิกโปรด" : "เพลงโปรด";
    renderLibrary();
    return;
  }
  if (remove) {
    if (remove.dataset.lib === "favorite") removeFavorite(remove.dataset.removeLib);
    else removeHistory(remove.dataset.removeLib);
    renderLibrary();
    return;
  }
  if (readd && !readd.disabled) {
    readd.disabled = true;
    await queueSong(songFromButton(readd));
    renderLibrary();
  }
}

$("#results").addEventListener("click", async (event) => {
  const fav = event.target.closest("[data-fav]");
  if (fav) {
    await handleLibraryClick(event);
    return;
  }
  const button = event.target.closest("[data-add]");
  if (!button || button.disabled) return;
  button.disabled = true;
  await queueSong(songFromButton(button));
  markAddedButtons();
});

$("#library-panel").addEventListener("click", (event) => {
  handleLibraryClick(event);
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
    let meta;
    try {
      if (mediaServerConfigured() && (await wakeMediaServer())) meta = await mediaVideo(videoId, roomId);
    } catch {
      meta = null;
    }
    if (!meta) meta = await api(`/api/video?v=${encodeURIComponent(videoId)}`);
    await queueSong(meta);
    $("#song-url").value = "";
  } catch (error) {
    showError("#add-error", error.message);
  }
});

setInterval(() => {
  if (latestState?.current) renderLyrics();
}, 400);
