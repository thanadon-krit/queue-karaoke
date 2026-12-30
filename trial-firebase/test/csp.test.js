import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function cspFrom(file) {
  const text = readFileSync(file, "utf8");
  const match = text.match(/Content-Security-Policy = "([^"]+)"/);
  assert.ok(match, `ไม่พบ CSP ใน ${file}`);
  return match[1];
}

test("production CSP allows US and regional Realtime Database hosts", () => {
  for (const file of [path.join(root, "netlify.toml"), path.join(root, "../netlify.toml")]) {
    const csp = cspFrom(file);
    assert.match(csp, /https:\/\/\*\.firebaseio\.com/);
    assert.match(csp, /wss:\/\/\*\.firebaseio\.com/);
    assert.match(csp, /https:\/\/\*\.firebasedatabase\.app/);
    assert.match(csp, /wss:\/\/\*\.firebasedatabase\.app/);
    assert.match(csp, /script-src[^;]*https:\/\/\*\.firebasedatabase\.app/);
    assert.match(csp, /script-src[^;]*https:\/\/\*\.firebaseio\.com/);
    assert.match(csp, /script-src[^;]*https:\/\/apis\.google\.com/);
    assert.match(csp, /frame-src[^;]*https:\/\/\*\.firebaseapp\.com/);
    assert.match(csp, /frame-src[^;]*https:\/\/\*\.firebasedatabase\.app/);
    assert.match(csp, /frame-src[^;]*https:\/\/\*\.firebaseio\.com/);
  }
});
