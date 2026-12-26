import test from "node:test";
import assert from "node:assert/strict";
import {
  karaokeQuery,
  isKaraokeTitle,
  parseDurationText,
  rankResults,
  safeThumbnail,
} from "../server/karaoke.js";
import { parseLrc, cleanTrackTitle, splitTitleArtist } from "../server/lyrics.js";
import { isYoutubeVideoId } from "../server/youtube.js";

test("detects karaoke titles in Thai and English", () => {
  assert.equal(isKaraokeTitle("คาราโอเกะ ใจสั่งมา"), true);
  assert.equal(isKaraokeTitle("Song Name Karaoke Version"), true);
  assert.equal(isKaraokeTitle("ใจสั่งมา Official MV"), false);
  assert.equal(isKaraokeTitle("ใจสั่งมา - LOSO 【OFFICIAL MV】", "GMM GRAMMY OFFICIAL"), false);
  assert.equal(isKaraokeTitle("ใจสั่งมา - เสก โลโซ(เนื้อเพลง)"), false);
});

test("karaoke filter appends a karaoke keyword", () => {
  assert.equal(karaokeQuery("ใจสั่งมา"), "ใจสั่งมา คาราโอเกะ");
  assert.equal(karaokeQuery("hello"), "hello karaoke");
  assert.equal(karaokeQuery("hello karaoke"), "hello karaoke");
});

test("karaoke ranking drops official music videos", () => {
  const ranked = rankResults(
    [
      { title: "ใจสั่งมา - LOSO 【OFFICIAL MV】", author: "GMM GRAMMY OFFICIAL" },
      { title: "คาราโอเกะ ใจสั่งมา - LOSO", author: "GMM Karaoke" },
    ],
    "ใจสั่งมา",
    { karaoke: true },
  );
  assert.equal(ranked.length, 1);
  assert.match(ranked[0].title, /คาราโอเกะ/);
});

test("search ranking prefers titles that contain the query", () => {
  const ranked = rankResults(
    [
      { title: "ข่าวบันเทิงประจำวัน", author: "News" },
      { title: "พิง - นนท์ ธนนท์", author: "LOVEiS" },
    ],
    "พิง พิมพ์ชนก",
  );
  assert.equal(ranked[0].title, "พิง - นนท์ ธนนท์");
});

test("parses duration text and LRC timestamps", () => {
  assert.equal(parseDurationText("3:52"), 232);
  const lines = parseLrc("[00:01.00]สวัสดี\n[00:04.50]คาราโอเกะ");
  assert.equal(lines[0].text, "สวัสดี");
  assert.equal(lines[1].time, 4.5);
  assert.equal(cleanTrackTitle("ใจสั่งมา [Official Karaoke]"), "ใจสั่งมา");
  assert.equal(cleanTrackTitle("ใจสั่งมา - LOSO 【OFFICIAL MV】"), "ใจสั่งมา LOSO");
  assert.deepEqual(splitTitleArtist("ใจสั่งมา - LOSO 【OFFICIAL MV】"), {
    track: "ใจสั่งมา",
    artist: "LOSO",
    query: "ใจสั่งมา LOSO",
  });
});

test("accepts only YouTube video ids and thumbnail hosts", () => {
  assert.equal(isYoutubeVideoId("dQw4w9WgXcQ"), true);
  assert.equal(isYoutubeVideoId("https://example.com"), false);
  assert.equal(isYoutubeVideoId("../etc/passwd"), false);
  assert.equal(
    safeThumbnail("https://evil.example/x.jpg", "dQw4w9WgXcQ"),
    "https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg",
  );
});
