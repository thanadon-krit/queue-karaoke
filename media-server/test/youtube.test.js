import test from "node:test";
import assert from "node:assert/strict";
import { assertAllowedMediaUrl, extractVideoId, isAllowedMediaHost } from "../src/youtube.js";
import { pickPlayback } from "../src/ytdlp.js";
import { issueTicket, readTicket } from "../src/auth.js";
import { rateLimit, resetRateLimit } from "../src/rate-limit.js";

process.env.MEDIA_SECRET = "test-secret-value-32chars-min";
process.env.FIREBASE_PROJECT_ID = "demo";
process.env.FIREBASE_DATABASE_URL = "http://127.0.0.1:9000";
process.env.ALLOWED_ORIGINS = "http://127.0.0.1:4173";

test("extracts YouTube ids and rejects other hosts", () => {
  assert.equal(extractVideoId("dQw4w9wgGcQ"), "dQw4w9wgGcQ");
  assert.equal(extractVideoId("https://youtu.be/dQw4w9wgGcQ"), "dQw4w9wgGcQ");
  assert.equal(extractVideoId("https://www.youtube.com/watch?v=dQw4w9wgGcQ"), "dQw4w9wgGcQ");
  assert.equal(extractVideoId("https://example.com/watch?v=dQw4w9wgGcQ"), null);
});

test("allows only YouTube media hosts", () => {
  assert.equal(isAllowedMediaHost("rr1---sn-abc.googlevideo.com"), true);
  assert.equal(isAllowedMediaHost("evil.example"), false);
  assert.throws(() => assertAllowedMediaUrl("https://example.com/video.mp4"));
});

test("prefers progressive mp4 under the height cap", () => {
  const picked = pickPlayback({
    formats: [
      { url: "https://r.googlevideo.com/v", vcodec: "avc1", acodec: "none", height: 720 },
      { url: "https://r.googlevideo.com/a", vcodec: "none", acodec: "mp4a", abr: 128 },
      { url: "https://r.googlevideo.com/p", vcodec: "avc1", acodec: "mp4a", height: 360, ext: "mp4" },
    ],
  });
  assert.equal(picked.mode, "progressive");
  assert.equal(picked.height, 360);
});

test("issues and reads room tickets", () => {
  process.env.MEDIA_SECRET = "test-secret-value-32chars-min";
  const issued = issueTicket({ roomId: "ABC123", uid: "user1", isHost: true });
  const ticket = readTicket(issued.ticket);
  assert.equal(ticket.roomId, "ABC123");
  assert.equal(ticket.isHost, true);
  assert.throws(() => readTicket("bad.ticket"));
});

test("rate limit blocks after the cap", () => {
  resetRateLimit();
  assert.equal(rateLimit("t", 2, 10000), true);
  assert.equal(rateLimit("t", 2, 10000), true);
  assert.equal(rateLimit("t", 2, 10000), false);
});
