import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const script = path.join(root, "scripts/write-config.js");
const dest = path.join(root, "public/js/firebase-config.js");
const mediaDest = path.join(root, "public/js/media-config.js");

function run(env) {
  return spawnSync(process.execPath, [script], {
    cwd: root,
    encoding: "utf8",
    env: { ...process.env, ...env },
  });
}

test("production build fails when Firebase env vars are missing", () => {
  const result = run({
    FIREBASE_USE_EMULATOR: "",
    FIREBASE_API_KEY: "",
    FIREBASE_AUTH_DOMAIN: "",
    FIREBASE_DATABASE_URL: "",
    FIREBASE_PROJECT_ID: "",
    FIREBASE_APP_ID: "",
    NETLIFY: "true",
  });
  assert.notEqual(result.status, 0);
  assert.match(`${result.stderr}${result.stdout}`, /FIREBASE_API_KEY/);
});

test("emulator build still writes localhost config", () => {
  const result = run({
    FIREBASE_USE_EMULATOR: "1",
    NETLIFY: "",
    FIREBASE_API_KEY: "",
  });
  assert.equal(result.status, 0, result.stderr);
  const source = readFileSync(dest, "utf8");
  assert.match(source, /127\.0\.0\.1:9000/);
  assert.match(source, /"useEmulator": true/);
  const media = readFileSync(mediaDest, "utf8");
  assert.match(media, /"serverUrl":/);
});

test("production build writes regional database URL from env", () => {
  const result = run({
    FIREBASE_USE_EMULATOR: "",
    NETLIFY: "true",
    FIREBASE_API_KEY: "demo-key",
    FIREBASE_AUTH_DOMAIN: "demo.firebaseapp.com",
    FIREBASE_DATABASE_URL: "https://demo-default-rtdb.asia-southeast1.firebasedatabase.app",
    FIREBASE_PROJECT_ID: "demo",
    FIREBASE_APP_ID: "demo-app",
  });
  assert.equal(result.status, 0, result.stderr);
  const source = readFileSync(dest, "utf8");
  assert.match(source, /asia-southeast1\.firebasedatabase\.app/);
  assert.match(source, /"useEmulator": false/);
  const restore = run({ FIREBASE_USE_EMULATOR: "1", NETLIFY: "" });
  assert.equal(restore.status, 0, restore.stderr);
});
