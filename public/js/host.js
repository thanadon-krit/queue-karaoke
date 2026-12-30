import {
  $,
  api,
  connectRoom,
  footerHtml,
  mediaLabel,
  renderQueue,
  roomIdFromPath,
  setThumb,
  storageKey,
} from "./shared.js";

$("#footer").innerHTML = footerHtml();

const roomId = roomIdFromPath();
const hostToken = localStorage.getItem(storageKey("host", roomId));
const joinUrl = `${location.origin}/r/${roomId}`;

const video = $("#video");
const instrumental = $("#instrumental");

let currentSongId = null;
let latestState = null;
let manageOpen = false;
let unlocked = false;
let vocalMode = "original";
let lyrics = { synced: [], plain: "", status: "missing" };
let lyricsSongId = null;
let failedSongId = null;
let advancingSongId = null;
let playRetryTimer = null;
let pendingSeek = 0;

$("#join-url").textContent = joinUrl;
$("#qr").src = `/api/rooms/${encodeURIComponent(roomId)}/qr.svg`;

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

function mediaText(song) {
  if (!song?.media) return "";
  if (song.media.status === "failed") return song.media.error || "เตรียมเพลงไม่สำเร็จ";
  if (song.media.status !== "ready") return "กำลังเตรียมวิดีโอสำหรับเล่นในแอป";
  if (!song.karaoke && song.media.instrumental === "working") return "กำลังแยกเสียงร้อง เล่นต้นฉบับไปก่อนได้";
  if (!song.karaoke && song.media.instrumental === "pending") return "รอคิวแยกเสียงร้อง เล่นต้นฉบับไปก่อนได้";
  if (!song.karaoke && song.media.instrumental === "failed") return "แยกเสียงร้องไม่สำเร็จ เล่นต้นฉบับได้ตามปกติ";
  if (song.media.lyrics === "missing") return "ยังไม่มีเนื้อเพลงซิงก์ของเพลงนี้";
  return "";
}

function updateVocalButton(song) {
  const button = $("#vocal-btn");
  if (!song || song.karaoke || song.media?.status === "failed") {
    button.hidden = true;
    return;
  }
  button.hidden = false;
  const ready = song.media?.instrumental === "ready";
  button.disabled = !ready;
  if (!ready) {
    button.textContent = "กำลังเตรียมดนตรีล้วน";
    return;
  }
  button.textContent = vocalMode === "instrumental" ? "เปิดเสียงร้อง" : "ปิดเสียงร้อง";
}

function applyVocalMode() {
  if (vocalMode === "instrumental" && instrumental.src) {
    video.muted = true;
    instrumental.muted = false;
    if (unlocked && !video.paused) {
      instrumental.currentTime = video.currentTime;
      instrumental.play().catch(() => undefined);
    }
  } else {
    video.muted = false;
    instrumental.pause();
  }
}

function syncInstrumental(force = false) {
  if (vocalMode !== "instrumental" || !instrumental.src) return;
  if (force || Math.abs(instrumental.currentTime - video.currentTime) > 0.18) {
    instrumental.currentTime = video.currentTime;
  }
}

function renderLyrics() {
  const layer = $("#lyrics-layer");
  if (!lyrics.synced.length) {
    layer.hidden = true;
    return;
  }
  layer.hidden = false;
  const t = video.currentTime || 0;
  let index = lyrics.synced.findIndex((line, i) => {
    const next = lyrics.synced[i + 1];
    return t >= line.time && (!next || t < next.time);
  });
  if (index < 0) index = 0;
  $("#lyric-prev").textContent = lyrics.synced[index - 1]?.text || "";
  $("#lyric-now").textContent = lyrics.synced[index]?.text || "";
  $("#lyric-next").textContent = lyrics.synced[index + 1]?.text || "";
}

async function loadLyrics(song) {
  if (!song) {
    lyrics = { synced: [], plain: "", status: "missing" };
    lyricsSongId = null;
    renderLyrics();
    return;
  }
  if (lyricsSongId === song.id) return;
  lyricsSongId = song.id;
  try {
    lyrics = await api(`/api/media/${encodeURIComponent(song.videoId)}/lyrics`);
  } catch {
    lyrics = { synced: [], plain: "", status: "missing" };
  }
  renderLyrics();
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
    if (currentSongId && currentSongId !== state.current.id) {
      vocalMode = "original";
    }
    $("#now-title").textContent = state.current.title;
    $("#now-meta").textContent = `จองโดย ${state.current.nickname}${state.current.karaoke ? " · คาราโอเกะ" : ""}`;
    setThumb($("#now-thumb"), state.current);
    $("#media-status").textContent = mediaText(state.current);
    updateVocalButton(state.current);
    const ready = state.current.media?.status === "ready";
    $("#player-empty").hidden = ready;
    video.classList.toggle("player-hidden", !ready);
    if (!ready) {
      $("#player-empty").textContent =
        state.current.media?.status === "failed"
          ? state.current.media.error || "เตรียมเพลงนี้ไม่สำเร็จ"
          : "กำลังเตรียมวิดีโอ...";
    }
    loadLyrics(state.current);
  } else {
    const upcoming = state.queue[0] || null;
    $("#now-title").textContent = state.queue.length ? "พร้อมเล่นเพลงแรก" : "รอเพลงแรกในคิว";
    $("#now-meta").textContent = upcoming ? `คิวแรก · จองโดย ${upcoming.nickname}` : "";
    $("#media-status").textContent = upcoming ? mediaLabel(upcoming) : "";
    setThumb($("#now-thumb"), upcoming);
    $("#player-empty").hidden = false;
    video.classList.add("player-hidden");
    $("#player-empty").textContent = state.queue.length ? "กดเล่นเพื่อเริ่มเพลงแรก" : "ยังไม่มีเพลงที่กำลังเล่น";
    $("#vocal-btn").hidden = true;
    loadLyrics(null);
  }

  updatePlayButton(state);
  syncPlayer(state);
  if (
    state.playbackStarted &&
    state.current?.media?.status === "failed" &&
    failedSongId !== state.current.id
  ) {
    failedSongId = state.current.id;
    hostPost(`/api/rooms/${roomId}/unplayable`, { songId: state.current.id }).catch(() => undefined);
  }
}

function updatePlayButton(state) {
  const button = $("#play-btn");
  const ready = state.current?.media?.status === "ready";
  const needsGesture = Boolean(state.playbackStarted && state.current && (!unlocked || video.paused));
  if (!state.playbackStarted) {
    button.disabled = !(state.current || state.queue.length);
    button.lastChild.textContent = " เล่น";
    $("#play-hint").hidden = false;
    $("#play-hint").textContent = "กดเล่นหนึ่งครั้งเมื่อเพลงแรกพร้อม เพลงถัดไปจะเล่นต่อเอง";
    return;
  }
  if (needsGesture) {
    button.disabled = !ready;
    button.lastChild.textContent = " เล่นต่อ";
    $("#play-hint").hidden = false;
    $("#play-hint").textContent = "กดเล่นต่อเพื่อให้เพลงเดินต่อบนจอนี้";
    return;
  }
  button.disabled = true;
  button.lastChild.textContent = " เล่น";
  $("#play-hint").hidden = true;
}

function positionKey(songId) {
  return `kuerong:pos:${roomId}:${songId}`;
}

function savePosition() {
  if (!currentSongId || !video.duration || video.ended) return;
  sessionStorage.setItem(positionKey(currentSongId), String(video.currentTime || 0));
}

function restorePosition() {
  if (!currentSongId) return;
  const saved = Number(sessionStorage.getItem(positionKey(currentSongId)) || 0);
  pendingSeek = saved > 1 ? saved : 0;
  if (pendingSeek && video.readyState >= 1) {
    video.currentTime = Math.min(pendingSeek, Math.max(0, (video.duration || pendingSeek) - 0.25));
    pendingSeek = 0;
  }
}

async function tryPlay() {
  if (!video.src) return false;
  try {
    restorePosition();
    await video.play();
    if (vocalMode === "instrumental") applyVocalMode();
    if (latestState) updatePlayButton(latestState);
    return true;
  } catch {
    if (latestState) updatePlayButton(latestState);
    return false;
  }
}

function schedulePlayRetry() {
  if (playRetryTimer) return;
  playRetryTimer = setTimeout(() => {
    playRetryTimer = null;
    if (unlocked && latestState?.playbackStarted && video.paused && video.src) {
      tryPlay();
    }
  }, 400);
}

function syncPlayer(state) {
  if (!state.current) {
    if (currentSongId) {
      video.pause();
      instrumental.pause();
      video.removeAttribute("src");
      instrumental.removeAttribute("src");
      currentSongId = null;
    }
    return;
  }
  if (state.current.media?.status !== "ready") return;
  if (currentSongId !== state.current.id) {
    currentSongId = state.current.id;
    vocalMode = "original";
    video.src = `/api/media/${encodeURIComponent(state.current.videoId)}/video`;
    restorePosition();
    if (state.current.media?.instrumental === "ready") {
      instrumental.src = `/api/media/${encodeURIComponent(state.current.videoId)}/instrumental`;
    } else {
      instrumental.removeAttribute("src");
    }
    applyVocalMode();
    if (state.playbackStarted && unlocked) {
      tryPlay().then((ok) => {
        if (!ok) schedulePlayRetry();
      });
    }
  } else if (state.current.media?.instrumental === "ready" && !instrumental.src) {
    instrumental.src = `/api/media/${encodeURIComponent(state.current.videoId)}/instrumental`;
    updateVocalButton(state.current);
  } else if (state.playbackStarted && unlocked && video.paused && video.src && !video.ended) {
    tryPlay().then((ok) => {
      if (!ok) schedulePlayRetry();
    });
  }
}

async function refreshRoom() {
  const data = await api(`/api/rooms/${roomId}`);
  applyState(data.room);
  return data.room;
}

async function advanceEnded(songId) {
  if (!songId || advancingSongId === songId) return;
  advancingSongId = songId;
  instrumental.pause();
  try {
    const data = await hostPost(`/api/rooms/${roomId}/ended`, { songId });
    applyState(data.room);
  } catch (error) {
    try {
      const room = await refreshRoom();
      if (room.current?.id === songId) {
        const retry = await hostPost(`/api/rooms/${roomId}/ended`, { songId });
        applyState(retry.room);
      }
    } catch (retryError) {
      setNotice(retryError.message || error.message);
    }
  } finally {
    if (advancingSongId === songId) advancingSongId = null;
  }
}

async function hostPost(path, body) {
  return api(path, { method: "POST", token: hostToken, body });
}

if (!hostToken) {
  $("#room-label").textContent = "หน้านี้ใช้ได้เฉพาะเครื่องที่เปิดห้อง";
  $("#play-btn").disabled = true;
  $("#skip-btn").disabled = true;
  $("#manage-btn").disabled = true;
} else {
  connectRoom(roomId, applyState);
  api(`/api/rooms/${roomId}`)
    .then((data) => applyState(data.room))
    .catch((error) => {
      $("#room-label").textContent = error.message;
    });
}

async function startOrResume() {
  unlocked = true;
  try {
    if (!latestState?.playbackStarted) {
      const data = await hostPost(`/api/rooms/${roomId}/play`, {});
      applyState(data.room);
    } else if (latestState) {
      applyState(latestState);
    }
    if (latestState?.current?.media?.status === "ready") {
      if (currentSongId !== latestState.current.id || !video.src) {
        currentSongId = latestState.current.id;
        video.src = `/api/media/${encodeURIComponent(latestState.current.videoId)}/video`;
      }
      await tryPlay();
    }
  } catch (error) {
    setNotice(error.message);
  }
}

$("#play-btn").addEventListener("click", () => {
  startOrResume();
});

video.addEventListener("click", () => {
  if (video.paused) startOrResume();
});

$("#vocal-btn").addEventListener("click", () => {
  if (!latestState?.current || latestState.current.media?.instrumental !== "ready") return;
  vocalMode = vocalMode === "instrumental" ? "original" : "instrumental";
  applyVocalMode();
  updateVocalButton(latestState.current);
});

$("#skip-btn").addEventListener("click", async () => {
  try {
    const data = await hostPost(`/api/rooms/${roomId}/skip`, {});
    applyState(data.room);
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
  if (!button) return;
  try {
    await hostPost(`/api/rooms/${roomId}/settings`, { songLimit: Number(button.dataset.limit) });
  } catch (error) {
    setNotice(error.message);
  }
});

$("#accept-btn").addEventListener("click", async () => {
  if (!latestState) return;
  try {
    await hostPost(`/api/rooms/${roomId}/settings`, { accepting: !latestState.accepting });
  } catch (error) {
    setNotice(error.message);
  }
});

$("#queue").addEventListener("click", async (event) => {
  const move = event.target.closest("[data-move]");
  const remove = event.target.closest("[data-remove]");
  try {
    if (move) {
      await hostPost(`/api/rooms/${roomId}/queue/move`, {
        songId: move.dataset.id,
        direction: move.dataset.move,
      });
    } else if (remove) {
      await hostPost(`/api/rooms/${roomId}/queue/remove`, { songId: remove.dataset.remove });
    }
  } catch (error) {
    setNotice(error.message);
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

video.addEventListener("ended", () => {
  if (!latestState?.current) return;
  advanceEnded(latestState.current.id);
});

video.addEventListener("pause", () => {
  instrumental.pause();
  if (latestState) updatePlayButton(latestState);
});

video.addEventListener("play", () => {
  if (latestState) updatePlayButton(latestState);
});

setInterval(() => {
  if (!latestState?.current || !latestState.playbackStarted) return;
  if (video.ended && advancingSongId !== latestState.current.id) {
    advanceEnded(latestState.current.id);
    return;
  }
  if (
    unlocked &&
    latestState.current.media?.status === "ready" &&
    video.paused &&
    !video.ended &&
    video.src
  ) {
    tryPlay();
  }
}, 2000);

video.addEventListener("error", async () => {
  if (!latestState?.current || latestState.current.media?.status !== "ready") return;
  try {
    await hostPost(`/api/rooms/${roomId}/unplayable`, { songId: latestState.current.id });
  } catch {
    // Ignore and wait for the next state update.
  }
});

video.addEventListener("loadedmetadata", () => {
  restorePosition();
});
video.addEventListener("timeupdate", () => {
  syncInstrumental();
  renderLyrics();
  savePosition();
});
video.addEventListener("seeked", () => syncInstrumental(true));
video.addEventListener("play", () => {
  if (vocalMode === "instrumental") applyVocalMode();
});
