import { $, api, footerHtml } from "./shared.js";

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
    const data = await api("/api/rooms", { method: "POST", body: { name, accessCode } });
    localStorage.setItem(`kuerong:host:${data.room.id}`, data.hostToken);
    location.href = `/host/${data.room.id}`;
  } catch (error) {
    errorEl.hidden = false;
    errorEl.textContent = error.message;
    button.disabled = false;
  }
});
