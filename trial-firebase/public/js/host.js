import {
  $,
  api,
  escapeHtml,
  footerHtml,
  mediaLabel,
  renderQueue,
  roomIdFromPath,
  setThumb,
} from "./shared.js";
import {
  hostLyricsHidden,
  listSavedQueues,
  removeSavedQueue,
  saveQueueSnapshot,
  setHostLyricsHidden,
} from "./library.js";
import {
  closeRoom,
  currentUid,
  ensureAuth,
  finishCurrent,
  loadRoom,
  moveSong,
  promoteIfIdle,
  publishPlayback,
  removeSong,
  restoreQueue,
  skipCurrent,
  startPlayback,
  updateSettings,
  watchRoom,
} from "./rooms.js";
import { consumeOwnerFragment, ownerLink, readOwnerCode } from "./owner-code.js";

$("#footer").innerHTML = footerHtml();

const roomId = roomIdFromPath();
const joinUrl = `${location.origin}/r/${roomId}`;

let currentSongId = null;
let latestState = null;
let manageOpen = false;
let unlocked = false;
let player = null;
let playerReady = false;
let pendingVideoId = null;
let embedBlocked = false;
let advancingSongId = null;
let isHost = false;
let playWatchTimer = null;
let lyricsSongId = null;
let lyrics = { status: "missing", synced: [], plain: "" };
let lyricsHidden = hostLyricsHidden();

$("#join-url").textContent = joinUrl;

function setNotice(text) {
  const el = $("#notice");
  if (!text) {
    el.hidden = true;
    el.textContent = "";
    return;
  }
  el.hidden = false;
  el.textContent = text;
}

function renderLimits(limit) {
  const row = $("#limit-row");
  row.innerHTML = [1, 2, 3, 4, 5]
    .map(
      (value) =>
        `<button class="btn btn-secondary${value === limit ? " active" : ""}" type="button" data-limit="${value}">${value}</button>`,
    )
    .join("");
}

function applyState(state) {
  latestState = state;
  $("#room-label").textContent = isHost
    ? `${state.name} · ${state.id}`
    : "หน้านี้ใช้ได้เฉพาะเครื่องที่เปิดห้อง";
  document.title = `${state.name} · คิวร้อง`;
  $("#queue-count").textContent = `${state.queue.length} เพลง`;
  renderQueue($("#queue"), state.queue, { manage: manageOpen });
  renderLimits(state.songLimit);
  $("#accept-btn").textContent = state.accepting ? "หยุดรับเพลงชั่วคราว" : "เปิดรับเพลงอีกครั้ง";
  setNotice(state.notice);

  if (state.current) {
    $("#now-title").textContent = state.current.title;
    $("#now-meta").textContent = `จองโดย ${state.current.nickname}${state.current.karaoke ? " · คาราโอเกะ" : ""}`;
    setThumb($("#now-thumb"), state.current);
    $("#media-status").textContent = embedBlocked
      ? "คลิปนี้ไม่อนุญาตให้เล่นในเว็บอื่น กดข้ามเพลงเพื่อไปเพลงถัดไป"
      : "เล่นผ่านตัวเล่น YouTube ซึ่งอาจมีโฆษณา";
    $("#player-empty").hidden = !embedBlocked;
    if (embedBlocked) {
      $("#player-empty").textContent = "คลิปนี้ไม่อนุญาตให้ฝังในหน้านี้ กดข้ามเพลงได้";
    }
  } else {
    embedBlocked = false;
    const upcoming = state.queue[0] || null;
    $("#now-title").textContent = state.queue.length ? "พร้อมเล่นเพลงแรก" : "รอเพลงแรกในคิว";
    $("#now-meta").textContent = upcoming ? `คิวแรก · จองโดย ${upcoming.nickname}` : "";
    $("#media-status").textContent = upcoming ? mediaLabel(upcoming) : "";
    setThumb($("#now-thumb"), upcoming);
    $("#player-empty").hidden = false;
    $("#player-empty").textContent = state.queue.length ? "กดเล่นเพื่อเริ่มเพลงแรก" : "ยังไม่มีเพลงที่กำลังเล่น";
  }

  updatePlayButton(state);
  syncPlayer(state);
  loadHostLyrics(state.current);
  renderHostLyrics();
  renderSavedQueues();
  if (isHost && state.playbackStarted && !state.current && state.queue.length) {
    promoteIfIdle(roomId).catch(() => undefined);
  }
}

function updatePlayButton(state) {
  const button = $("#play-btn");
  if (!isHost) {
    button.disabled = true;
    $("#skip-btn").disabled = true;
    $("#manage-btn").disabled = true;
    $("#save-queue-btn").disabled = true;
    $("#close-room-btn").disabled = true;
    return;
  }
  const needsGesture = Boolean(state.playbackStarted && state.current && !unlocked);
  if (!state.playbackStarted) {
    button.disabled = !(state.current || state.queue.length);
    button.lastChild.textContent = " เล่น";
    $("#play-hint").hidden = false;
    $("#play-hint").textContent = "กดเล่นหนึ่งครั้งเมื่อเพลงแรกพร้อม เพลงถัดไปจะเล่นต่อเอง";
    return;
  }
  if (needsGesture) {
    button.disabled = !state.current;
    button.lastChild.textContent = " เล่นต่อ";
    $("#play-hint").hidden = false;
    $("#play-hint").textContent = "กดเล่นต่อเพื่อให้เพลงเดินต่อบนจอนี้";
    return;
  }
  button.disabled = true;
  button.lastChild.textContent = " เล่น";
  $("#play-hint").hidden = true;
}

function loadYouTubeApi() {
  if (window.YT?.Player) return Promise.resolve();
  return new Promise((resolve) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve();
    };
  });
}

async function ensurePlayer() {
  await loadYouTubeApi();
  if (player) return player;
  player = new window.YT.Player("player", {
    width: "100%",
    height: "100%",
    playerVars: {
      autoplay: 0,
      rel: 0,
      modestbranding: 1,
      playsinline: 1,
      origin: location.origin,
    },
    events: {
      onReady: () => {
        playerReady = true;
        if (pendingVideoId) cueOrLoad(pendingVideoId, unlocked && latestState?.playbackStarted);
      },
      onStateChange: (event) => {
        if (event.data === window.YT.PlayerState.PLAYING) clearPlayWatch();
        if (event.data === window.YT.PlayerState.ENDED && latestState?.current) {
          advanceEnded(latestState.current.id);
        }
      },
      onError: (event) => {
        if ([101, 150, 100, 2, 5, 153].includes(event.data) && latestState?.current) {
          embedBlocked = true;
          $("#player-empty").hidden = false;
          $("#player-empty").textContent =
            event.data === 101 || event.data === 150
              ? "คลิปนี้ไม่อนุญาตให้ฝังในหน้านี้ กดข้ามเพลงได้"
              : event.data === 153
                ? "ตัวเล่น YouTube ตั้งค่าไม่สำเร็จ กดข้ามเพลงได้ หรือเปิดคลิปบน YouTube"
                : "เล่นคลิปนี้ในตัวเล่น YouTube ไม่ได้ กดข้ามเพลงได้";
          $("#media-status").textContent = $("#player-empty").textContent;
        }
      },
    },
  });
  return player;
}

function clearPlayWatch() {
  if (!playWatchTimer) return;
  clearTimeout(playWatchTimer);
  playWatchTimer = null;
}

function watchPlaybackStart(videoId) {
  clearPlayWatch();
  playWatchTimer = setTimeout(() => {
    playWatchTimer = null;
    if (!latestState?.current || latestState.current.videoId !== videoId || embedBlocked) return;
    const status = playerReady && player?.getPlayerState ? player.getPlayerState() : -1;
    if (status === window.YT?.PlayerState?.PLAYING || status === window.YT?.PlayerState?.BUFFERING) return;
    $("#media-status").textContent = "ตัวเล่น YouTube ยังไม่เริ่มเล่น กดข้ามเพลงได้ หรือเปิดคลิปบน YouTube";
    setNotice("ถ้าคลิปนี้เล่นในหน้านี้ไม่ได้ ให้กดข้ามเพลง");
  }, 8000);
}

function cueOrLoad(videoId, autoplay) {
  if (!playerReady || !player) {
    pendingVideoId = videoId;
    return;
  }
  pendingVideoId = null;
  embedBlocked = false;
  if (autoplay) {
    player.loadVideoById(videoId);
    watchPlaybackStart(videoId);
  } else {
    player.cueVideoById(videoId);
  }
}

function syncPlayer(state) {
  if (!state.current) {
    currentSongId = null;
    if (playerReady && player?.stopVideo) player.stopVideo();
    return;
  }
  if (currentSongId !== state.current.id) {
    currentSongId = state.current.id;
    embedBlocked = false;
    cueOrLoad(state.current.videoId, Boolean(state.playbackStarted && unlocked));
  } else if (state.playbackStarted && unlocked && playerReady && player?.getPlayerState) {
    const status = player.getPlayerState();
    if (status === window.YT.PlayerState.CUED || status === window.YT.PlayerState.UNSTARTED) {
      player.playVideo();
    }
  }
}

async function advanceEnded(songId) {
  if (!songId || advancingSongId === songId || !isHost) return;
  advancingSongId = songId;
  try {
    await finishCurrent(roomId, songId);
  } catch (error) {
    setNotice(error.message);
  } finally {
    if (advancingSongId === songId) advancingSongId = null;
  }
}

async function loadHostLyrics(song) {
  if (!song) {
    lyricsSongId = null;
    lyrics = { status: "missing", synced: [], plain: "" };
    renderHostLyrics();
    return;
  }
  if (lyricsSongId === song.id) return;
  lyricsSongId = song.id;
  $("#host-lyric-now").textContent = "กำลังหาเนื้อเพลง";
  $("#host-lyric-fallback").textContent = "";
  try {
    lyrics = await api(
      `/api/lyrics?title=${encodeURIComponent(song.title)}&author=${encodeURIComponent(song.author || "")}&duration=${song.durationSec || 0}`,
    );
  } catch {
    lyrics = { status: "missing", synced: [], plain: "" };
  }
  renderHostLyrics();
}

function hostPlaybackTime() {
  if (playerReady && player?.getCurrentTime) return player.getCurrentTime() || 0;
  return 0;
}

function renderHostLyrics() {
  const body = $("#host-lyrics-body");
  const toggle = $("#lyrics-toggle");
  body.hidden = lyricsHidden;
  toggle.textContent = lyricsHidden ? "แสดงเนื้อเพลง" : "ซ่อนเนื้อเพลง";
  if (lyricsHidden) return;
  const nowEl = $("#host-lyric-now");
  const nextEl = $("#host-lyric-next");
  const fallback = $("#host-lyric-fallback");
  if (!latestState?.current) {
    nowEl.textContent = "ยังไม่มีเพลงที่กำลังเล่น";
    nextEl.textContent = "";
    fallback.textContent = "";
    return;
  }
  if (lyrics.synced?.length) {
    const t = hostPlaybackTime();
    let index = lyrics.synced.findIndex((line, i) => {
      const next = lyrics.synced[i + 1];
      return t >= line.time && (!next || t < next.time);
    });
    if (index < 0) index = 0;
    nowEl.textContent = lyrics.synced[index]?.text || "";
    nextEl.textContent = lyrics.synced[index + 1]?.text || "";
    fallback.textContent = "ซิงก์ตามเวลาเล่นของจอนี้";
    return;
  }
  if (lyrics.plain) {
    const lines = lyrics.plain.split(/\n/).map((line) => line.trim()).filter(Boolean);
    nowEl.textContent = lines[0] || "มีเนื้อเพลงแบบไม่ซิงก์";
    nextEl.textContent = lines[1] || "";
    fallback.textContent = "ยังไม่มีเวลาซิงก์ คลิปคาราโอเกะมักมีเนื้อเพลงในวิดีโออยู่แล้ว";
    return;
  }
  nowEl.textContent = "ยังไม่มีเนื้อเพลงซิงก์ของเพลงนี้";
  nextEl.textContent = "";
  fallback.textContent = "ถ้าคลิปคาราโอเกะมีเนื้อเพลงในวิดีโอ ให้ดูที่ภาพได้ตามปกติ";
}

function renderSavedQueues() {
  const box = $("#saved-queues");
  const items = listSavedQueues();
  if (!items.length) {
    box.innerHTML = `<p class="hint">ยังไม่มีคิวที่บันทึกในเครื่องนี้</p>`;
    return;
  }
  box.innerHTML = items
    .map(
      (entry) => `<div class="saved-queue">
        <p>${escapeHtml(entry.name)} · ${entry.songs.length} เพลง</p>
        <div class="btn-row">
          <button class="btn btn-secondary" type="button" data-restore="${escapeHtml(entry.id)}">กู้คืนคิว</button>
          <button class="btn btn-secondary" type="button" data-forget="${escapeHtml(entry.id)}">ลบ</button>
        </div>
      </div>`,
    )
    .join("");
}

function makeQr() {
  $("#qr").src = `/api/qr?room=${encodeURIComponent(roomId)}&origin=${encodeURIComponent(location.origin)}`;
}

async function boot() {
  await ensureAuth();
  await makeQr();
  await ensurePlayer();
  const room = await loadRoom(roomId);
  isHost = room.hostUid === currentUid();
  if (!isHost) {
    $("#room-label").textContent = "หน้านี้ใช้ได้เฉพาะเครื่องที่เปิดห้อง";
    $("#play-btn").disabled = true;
    $("#skip-btn").disabled = true;
    $("#manage-btn").disabled = true;
    $("#close-room-btn").disabled = true;
    $("#save-queue-btn").disabled = true;
  }
  renderHostLyrics();
  renderSavedQueues();
  applyState(room);
  watchRoom(roomId, applyState, (error) => {
    showMissingRoom(error.message || "ไม่พบห้องนี้");
  });
}

function showMissingRoom(message) {
  $("#room-label").textContent = message;
  $("#host-shell").hidden = true;
  $("#room-missing").hidden = false;
  $("#room-missing h1").textContent = message;
  $("#play-btn").disabled = true;
  $("#skip-btn").disabled = true;
  $("#manage-btn").disabled = true;
  $("#save-queue-btn").disabled = true;
  $("#close-room-btn").disabled = true;
}

boot().catch((error) => {
  showMissingRoom(error.message || "ไม่พบห้องนี้");
});

async function startOrResume() {
  if (!isHost) return;
  unlocked = true;
  try {
    if (!latestState?.playbackStarted) {
      await startPlayback(roomId);
    }
    if (latestState?.current) {
      cueOrLoad(latestState.current.videoId, true);
    } else if (playerReady && latestState?.queue[0]) {
      // Wait for promoteIfIdle to set current, then the watcher will load it.
    }
    if (latestState) updatePlayButton(latestState);
  } catch (error) {
    setNotice(error.message);
  }
}

$("#play-btn").addEventListener("click", () => {
  startOrResume();
});

$("#skip-btn").addEventListener("click", async () => {
  if (!isHost) return;
  try {
    await skipCurrent(roomId);
  } catch (error) {
    setNotice(error.message);
  }
});

$("#manage-btn").addEventListener("click", () => {
  manageOpen = !manageOpen;
  $("#manage-panel").classList.toggle("open", manageOpen);
  $("#manage-btn span").textContent = manageOpen ? "ปิดหน้าจัดการ" : "จัดการห้อง";
  if (latestState) renderQueue($("#queue"), latestState.queue, { manage: manageOpen });
});

$("#limit-row").addEventListener("click", async (event) => {
  const button = event.target.closest("[data-limit]");
  if (!button || !isHost) return;
  try {
    await updateSettings(roomId, { songLimit: Number(button.dataset.limit) });
  } catch (error) {
    setNotice(error.message);
  }
});

$("#accept-btn").addEventListener("click", async () => {
  if (!latestState || !isHost) return;
  try {
    await updateSettings(roomId, { accepting: !latestState.accepting });
  } catch (error) {
    setNotice(error.message);
  }
});

$("#queue").addEventListener("click", async (event) => {
  if (!isHost) return;
  const move = event.target.closest("[data-move]");
  const remove = event.target.closest("[data-remove]");
  try {
    if (move) {
      await moveSong(roomId, move.dataset.id, move.dataset.move);
    } else if (remove) {
      await removeSong(roomId, remove.dataset.remove);
    }
  } catch (error) {
    setNotice(error.message);
  }
});

$("#lyrics-toggle").addEventListener("click", () => {
  lyricsHidden = !lyricsHidden;
  setHostLyricsHidden(lyricsHidden);
  renderHostLyrics();
});

$("#save-queue-btn").addEventListener("click", () => {
  if (!isHost || !latestState) return;
  const songs = [...(latestState.current ? [latestState.current] : []), ...latestState.queue];
  if (!songs.length) {
    setNotice("ยังไม่มีเพลงให้บันทึก");
    return;
  }
  saveQueueSnapshot(`${latestState.name} ${new Date().toLocaleString("th-TH")}`, songs);
  $("#restore-status").hidden = false;
  $("#restore-status").textContent = `บันทึกคิว ${songs.length} เพลงไว้ในเครื่องนี้แล้ว`;
  renderSavedQueues();
});

$("#saved-queues").addEventListener("click", async (event) => {
  if (!isHost) return;
  const restore = event.target.closest("[data-restore]");
  const forget = event.target.closest("[data-forget]");
  if (forget) {
    removeSavedQueue(forget.dataset.forget);
    renderSavedQueues();
    return;
  }
  if (!restore) return;
  const entry = listSavedQueues().find((item) => item.id === restore.dataset.restore);
  if (!entry) return;
  try {
    const result = await restoreQueue(roomId, entry.songs);
    const skipped = result.skipped.length
      ? ` กู้คืนไม่ได้ ${result.skipped.length} เพลง: ${result.skipped.map((item) => `${item.title} (${item.reason})`).join(", ")}`
      : "";
    $("#restore-status").hidden = false;
    $("#restore-status").textContent = `กู้คืนแล้ว ${result.restored.length} เพลง${skipped}`;
  } catch (error) {
    setNotice(error.message);
  }
});

$("#close-room-btn").addEventListener("click", async () => {
  if (!isHost) return;
  if (!confirm("ปิดห้องนี้และลบคิวทั้งหมดหรือไม่")) return;
  try {
    await closeRoom(roomId);
    location.href = "/";
  } catch (error) {
    setNotice(error.message);
  }
});

setInterval(() => {
  renderHostLyrics();
  if (!isHost || !latestState?.current || !playerReady || !player?.getCurrentTime) return;
  const status = player.getPlayerState?.();
  publishPlayback(roomId, {
    songId: latestState.current.id,
    currentTime: player.getCurrentTime() || 0,
    playing: status === window.YT?.PlayerState?.PLAYING,
  }).catch(() => undefined);
}, 2000);

consumeOwnerFragment();
if (readOwnerCode()) {
  $("#copy-owner-btn").hidden = false;
  $("#owner-link-hint").hidden = false;
}

$("#copy-owner-btn").addEventListener("click", async () => {
  const link = ownerLink();
  if (!link) return;
  try {
    await navigator.clipboard.writeText(link);
    $("#copy-owner-btn span").textContent = "คัดลอกลิงก์เจ้าของแล้ว";
    setTimeout(() => {
      $("#copy-owner-btn span").textContent = "คัดลอกลิงก์เจ้าของ";
    }, 1600);
  } catch {
    prompt("คัดลอกลิงก์เจ้าของนี้", link);
  }
});

$("#copy-btn").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(joinUrl);
    $("#copy-btn span").textContent = "คัดลอกแล้ว";
    setTimeout(() => {
      $("#copy-btn span").textContent = "คัดลอกลิงก์";
    }, 1600);
  } catch {
    prompt("คัดลอกลิงก์นี้", joinUrl);
  }
});
