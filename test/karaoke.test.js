import test from "node:test";
import assert from "node:assert/strict";
import { karaokeQuery, isKaraokeTitle, parseDurationText } from "../server/karaoke.js";
import { parseLrc, cleanTrackTitle } from "../server/lyrics.js";
import { isYoutubeVideoId } from "../server/youtube.js";

test("detects karaoke titles in Thai and English", () => {
  assert.equal(isKaraokeTitle("คาราโอเกะ ใจสั่งมา"), true);
  assert.equal(isKaraokeTitle("Song Name Karaoke Version"), true);
  assert.equal(isKaraokeTitle("ใจสั่งมา Official MV"), false);
});

test("karaoke filter appends a karaoke keyword", () => {
  assert.equal(karaokeQuery("ใจสั่งมา"), "ใจสั่งมา คาราโอเกะ");
  assert.equal(karaokeQuery("hello"), "hello karaoke");
  assert.equal(karaokeQuery("hello karaoke"), "hello karaoke");
});

test("parses duration text and LRC timestamps", () => {
  assert.equal(parseDurationText("3:52"), 232);
  const lines = parseLrc("[00:01.00]สวัสดี\n[00:04.50]คาราโอเกะ");
  assert.equal(lines[0].text, "สวัสดี");
  assert.equal(lines[1].time, 4.5);
  assert.equal(cleanTrackTitle("ใจสั่งมา [Official Karaoke]"), "ใจสั่งมา");
});

test("accepts only YouTube video ids", () => {
  assert.equal(isYoutubeVideoId("dQw4w9WgXcQ"), true);
  assert.equal(isYoutubeVideoId("https://example.com"), false);
  assert.equal(isYoutubeVideoId("../etc/passwd"), false);
});
