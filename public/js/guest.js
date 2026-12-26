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
let guestToken = localStorage.getItem(storageKey("guest", roomId));
let guestName = localStorage.getItem(storageKey("guest-name", roomId)) || "";
let latestState = null;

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

  $("#add-form").querySelector("button").disabled = !state.accepting;
}

function enterRoomUi() {
  $("#join-panel").hidden = true;
  $("#room-panel").hidden = false;
  $("#add-panel").hidden = false;
  $("#queue-panel").hidden = false;
  $("#guest-name").textContent = guestName;
}

async function loadRoom() {
  const data = await api(`/api/rooms/${roomId}`);
  applyState(data.room);
  $("#join-lead").textContent = `ห้อง ${data.room.name} · ใส่ชื่อเล่น เพื่อให้รู้ว่าเพลงไหนใครจอง`;
}

connectRoom(roomId, applyState);
loadRoom().catch((error) => {
  $("#room-label").textContent = error.message;
  $("#join-lead").textContent = error.message;
});

if (guestToken && guestName) {
  enterRoomUi();
}

$("#join-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showError("#join-error", "");
  try {
    const data = await api(`/api/rooms/${roomId}/join`, {
      method: "POST",
      body: { nickname: $("#nickname").value },
    });
    guestToken = data.guestToken;
    guestName = data.guest.nickname;
    localStorage.setItem(storageKey("guest", roomId), guestToken);
    localStorage.setItem(storageKey("guest-name", roomId), guestName);
    enterRoomUi();
    applyState(data.room);
  } catch (error) {
    showError("#join-error", error.message);
  }
});

$("#add-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  showError("#add-error", "");
  $("#add-ok").hidden = true;
  const button = $("#add-form").querySelector("button");
  button.disabled = true;
  try {
    await api(`/api/rooms/${roomId}/songs`, {
      method: "POST",
      token: guestToken,
      body: { url: $("#song-url").value },
    });
    $("#song-url").value = "";
    $("#add-ok").hidden = false;
    $("#add-ok").textContent = "เพิ่มเพลงเข้าคิวแล้ว";
  } catch (error) {
    if (error.status === 401) {
      localStorage.removeItem(storageKey("guest", roomId));
      localStorage.removeItem(storageKey("guest-name", roomId));
      location.reload();
      return;
    }
    showError("#add-error", error.message);
  } finally {
    button.disabled = latestState ? !latestState.accepting : false;
  }
});
