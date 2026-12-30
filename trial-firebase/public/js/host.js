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
import {
  ensureMediaSession,
  markMediaUnavailable,
  mediaMatch,
  mediaServerConfigured,
  mediaStreamUrl,
  wakeMediaServer,
} from "./media.js";

$("#footer").innerHTML = footerHtml();

const roomId = roomIdFromPath();
const joinUrl = `${location.origin}/r/${roomId}`;
const videoEl = $("#player-video");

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
let playbackMode = "youtube";
let vocalsOn = false;
let activeVideoId = null;
let mediaTicket = "";
let switchingVocal = false;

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

function setServerStatus(text) {
  const el = $("#server-status");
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

function usingMedia() {
  return playbackMode === "media" && Boolean(mediaTicket);
}

function applyState(state) {
  latestState = state;
  $("#room-label").textContent = `${state.name} · ${state.id}`;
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
      : usingMedia()
        ? vocalsOn
          ? "เล่นเพลงต้นฉบับผ่านเซิร์ฟเวอร์ ไม่มีโฆษณาคั่น"
          : "เล่นคาราโอเกะผ่านเซิร์ฟเวอร์ ไม่มีโฆษณาคั่น"
        : "เล่นผ่านตัวเล่น YouTube ซึ่งอาจมีโฆษณา";
    $("#player-empty").hidden = usingMedia() ? !videoEl.paused && Boolean(activeVideoId) : !embedBlocked;
    if (!state.playbackStarted || !unlocked) {
      $("#player-empty").hidden = false;
      $("#player-empty").textContent = "กดเล่นเพื่อเริ่มเพลง";
    } else if (embedBlocked && !usingMedia()) {
      $("#player-empty").hidden = false;
      $("#player-empty").textContent = "คลิปนี้ไม่อนุญาตให้ฝังในหน้านี้ กดข้ามเพลงได้";
    } else if (usingMedia()) {
      $("#player-empty").hidden = true;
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
  updateVocalButton(state);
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

function updateVocalButton(state) {
  const button = $("#vocal-btn");
  const show = Boolean(usingMedia() && state?.current && isHost);
  button.hidden = !show;
  button.disabled = switchingVocal || !show;
  button.textContent = vocalsOn ? "ปิดเสียงร้อง" : "เปิดเสียงร้อง";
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
        if (pendingVideoId && !usingMedia()) cueOrLoad(pendingVideoId, unlocked && latestState?.playbackStarted);
      },
      onStateChange: (event) => {
        if (event.data === window.YT.PlayerState.PLAYING) clearPlayWatch();
        if (event.data === window.YT.PlayerState.ENDED && latestState?.current && !usingMedia()) {
          advanceEnded(latestState.current.id);
        }
      },
      onError: (event) => {
        if ([101, 150, 100, 2, 5].includes(event.data) && latestState?.current && !usingMedia()) {
          embedBlocked = true;
          $("#player-empty").hidden = false;
          $("#player-empty").textContent =
            event.data === 101 || event.data === 150
              ? "คลิปนี้ไม่อนุญาตให้ฝังในหน้านี้ กดข้ามเพลงได้"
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
    if (!latestState?.current || latestState.current.videoId !== videoId || embedBlocked || usingMedia()) return;
    const status = playerReady && player?.getPlayerState ? player.getPlayerState() : -1;
    if (status === window.YT?.PlayerState?.PLAYING || status === window.YT?.PlayerState?.BUFFERING) return;
    $("#media-status").textContent = "ตัวเล่น YouTube ยังไม่เริ่มเล่น กดข้ามเพลงได้ หรือเปิดคลิปบน YouTube";
    setNotice("ถ้าคลิปนี้เล่นในหน้านี้ไม่ได้ ให้กดข้ามเพลง");
  }, 8000);
}

function showYoutubePlayer() {
  $("#player").hidden = false;
  videoEl.hidden = true;
  videoEl.pause();
}

function showMediaPlayer() {
  $("#player").hidden = true;
  videoEl.hidden = false;
  if (playerReady && player?.stopVideo) player.stopVideo();
}

function cueOrLoad(videoId, autoplay) {
  if (!playerReady || !player) {
    pendingVideoId = videoId;
    return;
  }
  pendingVideoId = null;
  embedBlocked = false;
  showYoutubePlayer();
  if (autoplay) {
    player.loadVideoById(videoId);
    watchPlaybackStart(videoId);
  } else {
    player.cueVideoById(videoId);
  }
}

async function playMedia(videoId, { startAt = 0, autoplay = false } = {}) {
  const session = await ensureMediaSession(roomId);
  mediaTicket = session.ticket;
  playbackMode = "media";
  activeVideoId = videoId;
  showMediaPlayer();
  videoEl.src = mediaStreamUrl(videoId, roomId, mediaTicket, startAt);
  if (startAt > 0.4) {
    const seek = () => {
      if (Number.isFinite(videoEl.duration) && videoEl.duration > 0) {
        videoEl.currentTime = Math.min(startAt, Math.max(0, videoEl.duration - 0.25));
      } else {
        videoEl.currentTime = startAt;
      }
    };
    videoEl.addEventListener("loadedmetadata", seek, { once: true });
  }
  if (autoplay) {
    try {
      await videoEl.play();
      $("#player-empty").hidden = true;
    } catch {
      $("#play-hint").hidden = false;
      $("#play-hint").textContent = "กดเล่นต่อเพื่อให้เพลงเดินต่อบนจอนี้";
    }
  }
  watchMediaStart(videoId);
}

function watchMediaStart(videoId) {
  clearPlayWatch();
  playWatchTimer = setTimeout(() => {
    playWatchTimer = null;
    if (!usingMedia() || activeVideoId !== videoId) return;
    if (videoEl.readyState >= 2 && videoEl.currentTime > 0) return;
    fallbackToYoutube("เล่นผ่านเซิร์ฟเวอร์ไม่สำเร็จ หรือ YouTube บล็อกไอพีของเซิร์ฟเวอร์");
  }, 8000);
}

async function fallbackToYoutube(reason) {
  markMediaUnavailable();
  playbackMode = "youtube";
  mediaTicket = "";
  unlocked = false;
  setServerStatus(reason || "เซิร์ฟเวอร์สื่อใช้ไม่ได้ จึงเล่นผ่านตัวเล่น YouTube ซึ่งอาจมีโฆษณา");
  $("#vocal-btn").hidden = true;
  await ensurePlayer();
  if (latestState?.current) {
    cueOrLoad(latestState.current.videoId, false);
    updatePlayButton(latestState);
  }
}

function syncPlayer(state) {
  if (!state.current) {
    currentSongId = null;
    activeVideoId = null;
    vocalsOn = false;
    if (playerReady && player?.stopVideo) player.stopVideo();
    videoEl.pause();
    videoEl.removeAttribute("src");
    return;
  }
  if (currentSongId !== state.current.id) {
    currentSongId = state.current.id;
    embedBlocked = false;
    vocalsOn = false;
    activeVideoId = state.current.videoId;
    const autoplay = Boolean(state.playbackStarted && unlocked);
    if (usingMedia() || playbackMode === "media") {
      playMedia(state.current.videoId, { autoplay }).catch((error) => {
        fallbackToYoutube(error.message);
      });
    } else {
      cueOrLoad(state.current.videoId, autoplay);
    }
  } else if (state.playbackStarted && unlocked) {
    if (usingMedia() && videoEl.paused && videoEl.src) {
      videoEl.play().catch(() => undefined);
    } else if (!usingMedia() && playerReady && player?.getPlayerState) {
      const status = player.getPlayerState();
      if (status === window.YT.PlayerState.CUED || status === window.YT.PlayerState.UNSTARTED) {
        player.playVideo();
      }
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
  if (usingMedia()) return videoEl.currentTime || 0;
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

async function prepareMedia() {
  if (!mediaServerConfigured()) {
    playbackMode = "youtube";
    setServerStatus("ยังไม่ได้ตั้งเซิร์ฟเวอร์สื่อ จึงเล่นผ่านตัวเล่น YouTube ซึ่งอาจมีโฆษณา");
    return;
  }
  $("#player-empty").hidden = false;
  $("#player-empty").textContent = "กำลังปลุกเซิร์ฟเวอร์…";
  const awake = await wakeMediaServer({
    onStatus: (text) => {
      setServerStatus(text);
      $("#player-empty").hidden = false;
      $("#player-empty").textContent = text;
    },
  });
  if (!awake) {
    playbackMode = "youtube";
    setServerStatus("ปลุกเซิร์ฟเวอร์ไม่สำเร็จ จึงเล่นผ่านตัวเล่น YouTube ซึ่งอาจมีโฆษณา");
    return;
  }
  try {
    const session = await ensureMediaSession(roomId);
    mediaTicket = session.ticket;
    playbackMode = "media";
    setServerStatus("เซิร์ฟเวอร์สื่อตอบแล้ว จะลองเล่นในแอปก่อน ถ้า YouTube บล็อกจะกลับไปใช้ตัวเล่น YouTube");
  } catch (error) {
    playbackMode = "youtube";
    setServerStatus(`${error.message} จึงเล่นผ่านตัวเล่น YouTube ซึ่งอาจมีโฆษณา`);
  }
}

async function boot() {
  if (mediaServerConfigured()) {
    $("#player-empty").hidden = false;
    $("#player-empty").textContent = "กำลังปลุกเซิร์ฟเวอร์…";
    setServerStatus("กำลังปลุกเซิร์ฟเวอร์…");
  }
  await ensureAuth();
  await makeQr();
  await prepareMedia();
  if (playbackMode !== "media") await ensurePlayer();
  const room = await loadRoom(roomId);
  isHost = room.hostUid === currentUid();
  if (!isHost) {
    $("#room-label").textContent = "หน้านี้ใช้ได้เฉพาะเครื่องที่เปิดห้อง";
    $("#play-btn").disabled = true;
    $("#skip-btn").disabled = true;
    $("#manage-btn").disabled = true;
    $("#close-room-btn").disabled = true;
    $("#save-queue-btn").disabled = true;
    $("#vocal-btn").disabled = true;
  }
  renderHostLyrics();
  renderSavedQueues();
  applyState(room);
  watchRoom(roomId, applyState, (error) => {
    $("#room-label").textContent = error.message;
  });
}

boot().catch((error) => {
  $("#room-label").textContent = error.message;
});

async function startOrResume() {
  if (!isHost) return;
  unlocked = true;
  try {
    if (!latestState?.playbackStarted) {
      await startPlayback(roomId);
    }
    if (latestState?.current) {
      if (usingMedia()) await playMedia(activeVideoId || latestState.current.videoId, { autoplay: true });
      else cueOrLoad(latestState.current.videoId, true);
    }
    if (latestState) updatePlayButton(latestState);
  } catch (error) {
    setNotice(error.message);
  }
}

$("#play-btn").addEventListener("click", () => {
  startOrResume();
});

$("#vocal-btn").addEventListener("click", async () => {
  if (!isHost || !usingMedia() || !latestState?.current || switchingVocal) return;
  switchingVocal = true;
  updateVocalButton(latestState);
  const at = hostPlaybackTime();
  const want = vocalsOn ? "karaoke" : "original";
  setServerStatus(want === "original" ? "กำลังหาเพลงต้นฉบับ…" : "กำลังหาคลิปคาราโอเกะ…");
  try {
    const match = await mediaMatch(latestState.current.videoId, roomId, want, latestState.current);
    vocalsOn = want === "original";
    await playMedia(match.videoId, { startAt: at, autoplay: true });
    setServerStatus(
      `สลับเป็น${vocalsOn ? "เพลงต้นฉบับ" : "คาราโอเกะ"}แล้ว จังหวะอาจเพี้ยนจากคลิปเดิมเล็กน้อย`,
    );
    $("#media-status").textContent = vocalsOn
      ? "เล่นเพลงต้นฉบับผ่านเซิร์ฟเวอร์ ไม่มีโฆษณาคั่น"
      : "เล่นคาราโอเกะผ่านเซิร์ฟเวอร์ ไม่มีโฆษณาคั่น";
  } catch (error) {
    setNotice(error.message);
    setServerStatus("สลับเสียงร้องไม่สำเร็จ ยังเล่นคลิปเดิมต่อ");
  } finally {
    switchingVocal = false;
    if (latestState) updateVocalButton(latestState);
  }
});

videoEl.addEventListener("ended", () => {
  if (usingMedia() && latestState?.current) advanceEnded(latestState.current.id);
});

videoEl.addEventListener("error", () => {
  if (!usingMedia() || !latestState?.current) return;
  fallbackToYoutube("เล่นผ่านเซิร์ฟเวอร์ไม่สำเร็จ หรือ YouTube บล็อกไอพีของเซิร์ฟเวอร์");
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
  if (!isHost || !latestState?.current) return;
  if (usingMedia()) {
    publishPlayback(roomId, {
      songId: latestState.current.id,
      currentTime: videoEl.currentTime || 0,
      playing: !videoEl.paused && !videoEl.ended,
    }).catch(() => undefined);
    return;
  }
  if (!playerReady || !player?.getCurrentTime) return;
  const status = player.getPlayerState?.();
  publishPlayback(roomId, {
    songId: latestState.current.id,
    currentTime: player.getCurrentTime() || 0,
    playing: status === window.YT?.PlayerState?.PLAYING,
  }).catch(() => undefined);
}, 2000);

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
