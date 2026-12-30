import test from "node:test";
import assert from "node:assert/strict";
import { searchVideos, clearSearchCache } from "../lib/search.js";

test("live search always returns karaoke for Thai and English queries", { timeout: 30000 }, async () => {
  clearSearchCache();
  const thai = await searchVideos("ใจสั่งมา");
  assert.equal(thai.karaoke, true);
  assert.ok(thai.results.length > 0, "ควรเจอคาราโอเกะภาษาไทย");
  assert.ok(thai.results.every((item) => item.karaoke), "ผลค้นหาต้องเป็นคาราโอเกะเท่านั้น");
  assert.ok(
    thai.results.some((item) => /ใจสั่งมา/.test(item.title)),
    "ผลคาราโอเกะควรมีชื่อเพลง",
  );

  const english = await searchVideos("shape of you");
  assert.ok(english.results.length > 0, "ควรเจอคาราโอเกะภาษาอังกฤษ");
  assert.ok(english.results.every((item) => item.karaoke), "ผลภาษาอังกฤษต้องเป็นคาราโอเกะเท่านั้น");
  assert.ok(
    english.results.some((item) => /shape of you/i.test(item.title)),
    "ผลภาษาอังกฤษควรตรงชื่อเพลง",
  );

  const cached = await searchVideos("shape of you");
  assert.equal(cached.cached, true);
  assert.ok(cached.results.every((item) => item.karaoke));
});
