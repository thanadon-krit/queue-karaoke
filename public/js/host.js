import {
  $,
  api,
  connectRoom,
  footerHtml,
  renderQueue,
  roomIdFromPath,
  setThumb,
  storageKey,
} from "./shared.js";

$("#footer").innerHTML = footerHtml();

const roomId = roomIdFromPath();
const hostToken = localStorage.getItem(storageKey("host", roomId));
const joinUrl = `${location.origin}/r/${roomId}`;

let player = null;
let playerReady = false;
let currentSongId = null;
let latestState = null;
let manageOpen = false;
let unlocked = false;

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
    $("#now-meta").textContent = `จองโดย ${state.current.nickname}`;
    setThumb($("#now-thumb"), state.current);
    $("#player-empty").hidden = true;
    $("#player").classList.remove("player-hidden");
  } else {
    const upcoming = state.queue[0] || null;
    $("#now-title").textContent = state.queue.length ? "พร้อมเล่นเพลงแรก" : "รอเพลงแรกในคิว";
    $("#now-meta").textContent = upcoming ? `คิวแรก · จองโดย ${upcoming.nickname}` : "";
    setThumb($("#now-thumb"), upcoming);
    $("#player-empty").hidden = false;
    $("#player").classList.add("player-hidden");
    $("#player-empty").textContent = state.queue.length
      ? "กดเล่นเพื่อเริ่มเพลงแรก"
      : "ยังไม่มีเพลงที่กำลังเล่น";
  }

  $("#play-btn").disabled = Boolean(state.playbackStarted && state.current);
  $("#play-hint").hidden = Boolean(state.playbackStarted);
  syncPlayer(state);
}

function syncPlayer(state) {
  if (!playerReady || !player) return;
  if (!state.current) {
    if (currentSongId) {
      player.stopVideo();
      currentSongId = null;
    }
    return;
  }
  if (currentSongId !== state.current.id) {
    currentSongId = state.current.id;
    if (state.playbackStarted && unlocked) {
      player.loadVideoById(state.current.videoId);
    } else {
      player.cueVideoById(state.current.videoId);
    }
  } else if (state.playbackStarted && unlocked) {
    const status = player.getPlayerState();
    if (status !== YT.PlayerState.PLAYING && status !== YT.PlayerState.BUFFERING) {
      player.playVideo();
    }
  }
}

async function hostPost(path, body) {
  return api(path, { method: "POST", token: hostToken, body });
}

function createPlayer() {
  if (player || typeof YT === "undefined" || !YT.Player) return;
  player = new YT.Player("player", {
    width: "100%",
    height: "100%",
    playerVars: {
      rel: 0,
      modestbranding: 1,
      playsinline: 1,
      origin: location.origin,
    },
    events: {
      onReady: () => {
        playerReady = true;
        if (latestState) syncPlayer(latestState);
      },
      onStateChange: async (event) => {
        if (event.data === YT.PlayerState.ENDED && latestState?.current) {
          try {
            await hostPost(`/api/rooms/${roomId}/ended`, { songId: latestState.current.id });
          } catch {
            // The next state event will resync the player.
          }
        }
      },
      onError: async () => {
        if (!latestState?.current) return;
        try {
          await hostPost(`/api/rooms/${roomId}/unplayable`, { songId: latestState.current.id });
        } catch {
          // Ignore and wait for the next state update.
        }
      },
    },
  });
}

window.addEventListener("youtube-iframe-ready", createPlayer);
if (window.YT && window.YT.Player) createPlayer();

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

$("#play-btn").addEventListener("click", async () => {
  unlocked = true;
  try {
    const data = await hostPost(`/api/rooms/${roomId}/play`, {});
    applyState(data.room);
    if (playerReady && data.room.current) {
      currentSongId = data.room.current.id;
      player.loadVideoById(data.room.current.videoId);
    }
  } catch (error) {
    setNotice(error.message);
  }
});

$("#skip-btn").addEventListener("click", async () => {
  try {
    await hostPost(`/api/rooms/${roomId}/skip`, {});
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
