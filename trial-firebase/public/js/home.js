import { $, footerHtml } from "./shared.js";
import { createRoom } from "./rooms.js";
import {
  consumeOwnerFragment,
  forgetOwnerCode,
  readOwnerCode,
  storeOwnerCode,
} from "./owner-code.js";

$("#footer").innerHTML = footerHtml();

const form = $("#create-form");
const errorEl = $("#form-error");
const codeInput = $("#access-code");
const forgetBtn = $("#forget-code-btn");
const rememberedHint = $("#code-remembered");

function syncRememberedUi() {
  const stored = readOwnerCode();
  const hasStored = Boolean(stored);
  if (hasStored && !codeInput.value) codeInput.value = stored;
  forgetBtn.hidden = !hasStored;
  rememberedHint.hidden = !hasStored;
}

consumeOwnerFragment();
syncRememberedUi();

window.addEventListener("hashchange", () => {
  consumeOwnerFragment();
  syncRememberedUi();
});

forgetBtn.addEventListener("click", () => {
  forgetOwnerCode();
  codeInput.value = "";
  syncRememberedUi();
  codeInput.focus();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorEl.hidden = true;
  const name = $("#room-name").value;
  const accessCode = codeInput.value;
  const button = form.querySelector("button[type=submit]");
  button.disabled = true;
  try {
    const room = await createRoom(name, accessCode);
    storeOwnerCode(accessCode);
    location.href = `/host/${room.id}`;
  } catch (error) {
    if (error.message === "รหัสเจ้าของไม่ถูกต้อง") {
      forgetOwnerCode();
      codeInput.value = "";
      syncRememberedUi();
    }
    errorEl.hidden = false;
    errorEl.textContent = error.message;
    button.disabled = false;
  }
});
