import test from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { setTimeout as delay } from "node:timers/promises";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const PORT = 34567;
const BASE = `http://127.0.0.1:${PORT}`;
const ACCESS = "TESTCODE1";

async function waitForHealth() {
  for (let i = 0; i < 40; i += 1) {
    try {
      const response = await fetch(`${BASE}/api/health`);
      if (response.ok) return;
    } catch {
      // Server is still starting.
    }
    await delay(100);
  }
  throw new Error("server did not start");
}

test("host permissions and guest limits are enforced over HTTP", async (t) => {
  const dataDir = await mkdtemp(path.join(tmpdir(), "kuerong-"));
  const child = spawn(process.execPath, ["server/index.js"], {
    env: {
      ...process.env,
      PORT: String(PORT),
      HOST: "127.0.0.1",
      DATA_DIR: dataDir,
      OWNER_ACCESS_CODE: ACCESS,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  t.after(() => {
    child.kill("SIGTERM");
  });
  await waitForHealth();

  const denied = await fetch(`${BASE}/api/rooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "ห้องทดสอบ", accessCode: "wrong" }),
  });
  assert.equal(denied.status, 403);

  const created = await fetch(`${BASE}/api/rooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "ห้องทดสอบ", accessCode: ACCESS }),
  }).then((res) => res.json());

  const roomId = created.room.id;
  const hostToken = created.hostToken;

  const joined = await fetch(`${BASE}/api/rooms/${roomId}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nickname: "มิ้น" }),
  }).then((res) => res.json());

  const guestDenied = await fetch(`${BASE}/api/rooms/${roomId}/settings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${joined.guestToken}`,
    },
    body: JSON.stringify({ songLimit: 1 }),
  });
  assert.equal(guestDenied.status, 403);

  const searchDenied = await fetch(`${BASE}/api/rooms/${roomId}/search?q=ใจสั่งมา`);
  assert.equal(searchDenied.status, 401);

  const spoofGuest = await fetch(`${BASE}/api/rooms/${roomId}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nickname: "ทดสอบ" }),
  }).then((res) => res.json());
  const spoof = await fetch(`${BASE}/api/rooms/${roomId}/songs`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${spoofGuest.guestToken}`,
    },
    body: JSON.stringify({
      url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ",
      karaoke: true,
      title: "คาราโอเกะ ปลอม",
    }),
  }).then((res) => res.json());
  assert.equal(spoof.song.karaoke, false);
  assert.notEqual(spoof.song.title, "คาราโอเกะ ปลอม");

  const limited = await fetch(`${BASE}/api/rooms/${roomId}/settings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${hostToken}`,
    },
    body: JSON.stringify({ songLimit: 1 }),
  });
  assert.equal(limited.status, 200);

  const first = await fetch(`${BASE}/api/rooms/${roomId}/songs`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${joined.guestToken}`,
    },
    body: JSON.stringify({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
  });
  assert.equal(first.status, 201);

  const second = await fetch(`${BASE}/api/rooms/${roomId}/songs`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${joined.guestToken}`,
    },
    body: JSON.stringify({ url: "https://youtu.be/dQw4w9WgXcQ" }),
  });
  assert.equal(second.status, 409);

  const paused = await fetch(`${BASE}/api/rooms/${roomId}/settings`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${hostToken}`,
    },
    body: JSON.stringify({ accepting: false }),
  });
  assert.equal(paused.status, 200);

  const other = await fetch(`${BASE}/api/rooms/${roomId}/join`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ nickname: "นนท์" }),
  }).then((res) => res.json());

  const blocked = await fetch(`${BASE}/api/rooms/${roomId}/songs`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${other.guestToken}`,
    },
    body: JSON.stringify({ url: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" }),
  });
  assert.equal(blocked.status, 409);

  const evil = await fetch(`${BASE}/api/media/../../etc/passwd/video`);
  assert.equal(evil.status, 404);

  const queryToken = await fetch(`${BASE}/api/rooms/${roomId}/settings?token=${hostToken}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ songLimit: 2 }),
  });
  assert.equal(queryToken.status, 403);

  let lastStatus = 0;
  for (let i = 0; i < 10; i += 1) {
    const attempt = await fetch(`${BASE}/api/rooms`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-Forwarded-For": `203.0.113.${i + 1}`,
      },
      body: JSON.stringify({ name: "ห้องปลอม", accessCode: "wrong-code" }),
    });
    lastStatus = attempt.status;
  }
  assert.equal(lastStatus, 429);

  const createdAfterFailures = await fetch(`${BASE}/api/rooms`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name: "ห้องหลังใส่รหัสผิด", accessCode: ACCESS }),
  });
  assert.equal(createdAfterFailures.status, 201);

  child.kill("SIGTERM");
  await once(child, "exit").catch(() => undefined);
});
