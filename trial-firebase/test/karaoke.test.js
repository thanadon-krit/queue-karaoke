import test from "node:test";
import assert from "node:assert/strict";
import {
  karaokeQuery,
  isKaraokeTitle,
  splitRankedResults,
  titleHasSong,
} from "../lib/karaoke.js";

test("detects karaoke titles in Thai and English", () => {
  assert.equal(isKaraokeTitle("คาราโอเกะ ใจสั่งมา"), true);
  assert.equal(isKaraokeTitle("Song Name Karaoke Version"), true);
  assert.equal(isKaraokeTitle("ใจสั่งมา Official MV"), false);
});

test("karaoke filter appends a karaoke keyword", () => {
  assert.equal(karaokeQuery("ใจสั่งมา"), "ใจสั่งมา คาราโอเกะ");
  assert.equal(karaokeQuery("hello"), "hello karaoke");
});

test("default results keep the requested song and hide unrelated news", () => {
  const ranked = splitRankedResults(
    [
      { videoId: "aaaaaaaaaaa", title: "ใบเฟิร์น พิมพ์ชนก ตกม้า!!", author: "TH STARS NEWS LINE", durationSec: 99 },
      { videoId: "bbbbbbbbbbb", title: "พิง - นนท์ ธนนท์", author: "LOVEiS", durationSec: 247 },
      { videoId: "ccccccccccc", title: "พิง พิมพ์ชนก เล่าข่าวเช้า", author: "ข่าวบันเทิง", durationSec: 180 },
    ],
    "พิง",
  );
  assert.equal(ranked.results[0].title, "พิง - นนท์ ธนนท์");
  assert.equal(titleHasSong({ title: "พิง - นนท์ ธนนท์" }, "พิง"), true);
});
