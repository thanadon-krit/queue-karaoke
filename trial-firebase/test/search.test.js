import test from "node:test";
import assert from "node:assert/strict";
import { searchVideos, clearSearchCache } from "../lib/search.js";

test("live search finds Thai karaoke and English songs", { timeout: 30000 }, async () => {
  clearSearchCache();
  const thai = await searchVideos("ใจสั่งมา", { karaoke: true });
  assert.ok(thai.results.length > 0, "ควรเจอคาราโอเกะภาษาไทย");
  assert.ok(
    thai.results.some((item) => /ใจสั่งมา/.test(item.title) && item.karaoke),
    "ผลคาราโอเกะควรมีชื่อเพลง",
  );

  const english = await searchVideos("shape of you", { karaoke: false });
  assert.ok(english.results.length > 0, "ควรเจอเพลงภาษาอังกฤษ");
  assert.ok(
    english.results.some((item) => /shape of you/i.test(item.title)),
    "ผลภาษาอังกฤษควรตรงชื่อเพลง",
  );

  const cached = await searchVideos("shape of you", { karaoke: false });
  assert.equal(cached.cached, true);
});
