import test from "node:test";
import assert from "node:assert/strict";
import { isKaraokeTitle, karaokeQuery } from "../src/karaoke.js";
import { songQueryFromTitle } from "../src/search.js";

test("default search asks YouTube for karaoke versions", () => {
  assert.equal(karaokeQuery("ใจสั่งมา"), "ใจสั่งมา คาราโอเกะ");
  assert.equal(karaokeQuery("shape of you"), "shape of you karaoke");
});

test("detects karaoke titles and strips them for matching", () => {
  assert.equal(isKaraokeTitle("ใจสั่งมา คาราโอเกะ"), true);
  assert.equal(isKaraokeTitle("ใจสั่งมา official MV"), false);
  assert.equal(songQueryFromTitle("ใจสั่งมา คาราโอเกะ (Karaoke)"), "ใจสั่งมา");
});
