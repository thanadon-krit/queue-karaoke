import { $, footerHtml } from "./shared.js";
import { createRoom } from "./rooms.js";

$("#footer").innerHTML = footerHtml();

const form = $("#create-form");
const errorEl = $("#form-error");

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  errorEl.hidden = true;
  const name = $("#room-name").value;
  const accessCode = $("#access-code").value;
  const button = form.querySelector("button");
  button.disabled = true;
  try {
    const room = await createRoom(name, accessCode);
    location.href = `/host/${room.id}`;
  } catch (error) {
    errorEl.hidden = false;
    errorEl.textContent = error.message;
    button.disabled = false;
  }
});
