import test from "node:test";
import assert from "node:assert/strict";
import {
  karaokeQuery,
  isKaraokeTitle,
  parseDurationText,
  rankResults,
  safeThumbnail,
  splitRankedResults,
  titleHasSong,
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
      { title: "ใบเฟิร์น พิมพ์ชนก ตกม้า!!", author: "TH STARS NEWS LINE", durationSec: 99 },
      { title: "พิง - นนท์ ธนนท์", author: "LOVEiS", durationSec: 247 },
    ],
    "พิง พิมพ์ชนก",
  );
  assert.equal(ranked[0].title, "พิง - นนท์ ธนนท์");
});

test("karaoke ranking keeps the searched song ahead of other songs", () => {
  const ranked = rankResults(
    [
      { title: "โต๊ะริม - นนท์ ธนนท์ คาราโอเกะ", author: "Karaoke", durationSec: 251 },
      { title: "พิง - นนท์ ธนนท์ คาราโอเกะ", author: "Karaoke", durationSec: 240 },
      { title: "พิง karaoke นนท์", author: "Karaoke", durationSec: 241 },
      { title: "พิง คาราโอเกะ คีย์ผู้หญิง", author: "Karaoke", durationSec: 242 },
    ],
    "พิง",
    { karaoke: true },
  );
  assert.equal(ranked[0].title.includes("พิง"), true);
  assert.equal(ranked.findIndex((item) => item.title.includes("โต๊ะริม")) > 0, true);
});

test("song matching uses whole Thai words and full English titles", () => {
  assert.equal(titleHasSong({ title: "นิราศเวียงพิงค์ คาราโอเกะ" }, "พิง"), false);
  assert.equal(titleHasSong({ title: "ฌอห์ณ พิงกี้ ละคร" }, "พิง"), false);
  assert.equal(titleHasSong({ title: "เขียนถึงคนบนฟ้า - พิง ลำพระเพลิง คาราโอเกะ" }, "พิง"), false);
  assert.equal(titleHasSong({ title: "พิง - นนท์ ธนนท์ คาราโอเกะ" }, "พิง"), true);
  assert.equal(titleHasSong({ title: "Backstreet Boys - Shape Of My Heart (Karaoke)" }, "shape of you"), false);
  assert.equal(titleHasSong({ title: "Ed Sheeran - Shape Of You (Karaoke)" }, "shape of you"), true);
  assert.equal(titleHasSong({ title: "นนท์ ธนนท์ - พิง" }, "พิง"), true);
  assert.equal(titleHasSong({ title: "MEYOU - พิง (Cover)" }, "พิง"), true);
  assert.equal(titleHasSong({ title: "ใจสั่งมาคาราโอเกะ เสก Loso" }, "ใจสั่งมา"), true);
  assert.equal(titleHasSong({ title: "【OFFICIAL MV】“พิง” [เพลงจากละครกระเช้าสีดา] - นนท์ ธนนท์" }, "พิง"), true);
});

test("default results keep soundtrack songs, channel matches, and attached karaoke titles", () => {
  const ping = splitRankedResults(
    [
      { title: "พิง - นนท์ ธนนท์", author: "LOVEiS", durationSec: 247 },
      { title: "【OFFICIAL MV】“พิง” [เพลงจากละครกระเช้าสีดา] - นนท์ ธนนท์", author: "one31", durationSec: 266 },
      { title: "นนท์ ธนนท์ - พิง", author: "NONT", durationSec: 250 },
      { title: "ใบเฟิร์น พิมพ์ชนก ตกม้า!!", author: "News", durationSec: 99 },
    ],
    "พิง",
  );
  assert.equal(ping.results.some((item) => item.title.includes("เพลงจากละคร")), true);
  assert.equal(ping.results.some((item) => item.title.startsWith("นนท์")), true);
  assert.equal(ping.results.some((item) => item.title.includes("ตกม้า")), false);

  const adele = splitRankedResults(
    [
      { title: "Adele - Hello (Official Music Video)", author: "Adele", durationSec: 295 },
      { title: "Adele - Easy On Me (Official Lyric Video)", author: "Adele", durationSec: 224 },
      { title: "Love In The Dark", author: "Adele", durationSec: 286 },
      { title: "Set Fire to the Rain", author: "Adele", durationSec: 242 },
    ],
    "Adele",
  );
  assert.equal(adele.results.some((item) => item.title === "Love In The Dark"), true);
  assert.equal(adele.results.some((item) => item.title === "Set Fire to the Rain"), true);

  const bodyslam = splitRankedResults(
    [
      { title: "ความเชื่อ", author: "bodyslam", durationSec: 260 },
      { title: "แสงสุดท้าย", author: "bodyslam", durationSec: 280 },
      { title: "เสี้ยววินาที", author: "bodyslam", durationSec: 250 },
      { title: "Bodyslam - ยาพิษ", author: "bodyslam", durationSec: 240 },
    ],
    "Bodyslam",
  );
  assert.equal(bodyslam.results.some((item) => item.title === "ความเชื่อ"), true);
  assert.equal(bodyslam.results.some((item) => item.title === "แสงสุดท้าย"), true);

  const palmy = splitRankedResults(
    [
      { title: "อยากร้องดังดัง - ปาล์มมี่【OFFICIAL MV】", author: "GMM", durationSec: 250 },
      { title: "คิดมาก - ปาล์มมี่ (เนื้อเพลง)", author: "GMM", durationSec: 240 },
      { title: "หลุมอากาศ - PALMY「Official MV」", author: "Genierock", durationSec: 230 },
      { title: "ซ่อนกลิ่น - PALMY「Official MV」", author: "Genierock", durationSec: 245 },
      { title: "ข่าวบันเทิงประจำวัน", author: "News", durationSec: 120 },
    ],
    "ปาล์มมี่",
  );
  assert.equal(palmy.results.some((item) => item.title.includes("PALMY")), true);
  assert.equal(palmy.results.some((item) => item.title.includes("ข่าว")), false);

  const jai = splitRankedResults(
    [
      { title: "ใจสั่งมาคาราโอเกะ เสก Loso", author: "Karaoke", durationSec: 230 },
      { title: "ซมซาน - LOSO คาราโอเกะ", author: "Karaoke", durationSec: 240 },
    ],
    "ใจสั่งมา",
    { karaoke: true },
  );
  assert.equal(jai.results.some((item) => item.title.includes("ใจสั่งมาคาราโอเกะ")), true);
  assert.equal(jai.results.some((item) => item.title.includes("ซมซาน")), false);
});

test("artist search keeps songs whose title puts the artist after the dash", () => {
  const ranked = rankResults(
    [
      { title: "โต๊ะริม คาราโอเกะ นนท์ ธนนท์", author: "Karaoke", durationSec: 243 },
      { title: "พิง - นนท์ ธนนท์ คาราโอเกะ", author: "Karaoke", durationSec: 240 },
      { title: "จำนน - นนท์ ธนนท์ คาราโอเกะ", author: "Karaoke", durationSec: 250 },
    ],
    "นนท์ ธนนท์",
    { karaoke: true },
  );
  assert.equal(ranked.some((item) => item.title.includes("พิง")), true);
  assert.equal(ranked.some((item) => item.title.includes("จำนน")), true);
  const romanized = rankResults(
    [
      { title: "คาราโอเกะ Undo - POP PONGKOOL", author: "GMM Karaoke", durationSec: 260 },
      { title: "พิง - นนท์ ธนนท์ NONT TANONT คาราโอเกะ", author: "Karaoke", durationSec: 240 },
      { title: "จำนน - นนท์ ธนนท์ NONT TANONT คาราโอเกะ", author: "Karaoke", durationSec: 250 },
      { title: "[KARAOKE] ใจลอย - NONT TANONT", author: "SINGTHAI", durationSec: 248 },
    ],
    "นนท์ ธนนท์",
    { karaoke: true },
  );
  assert.equal(romanized.findIndex((item) => item.title.includes("NONT TANONT")) < romanized.findIndex((item) => item.title.includes("Undo")), true);
});

test("song search keeps precise defaults and hides weaker results", () => {
  const songs = splitRankedResults(
    [
      { title: "ใบเฟิร์น พิมพ์ชนก ตกม้า!!", author: "News", durationSec: 99 },
      { title: "พิง - นนท์ ธนนท์", author: "LOVEiS", durationSec: 247 },
      { title: "พิง นนท์ live", author: "Channel", durationSec: 250 },
      { title: "พิง คาราโอเกะ", author: "Karaoke", durationSec: 240 },
    ],
    "พิง พิมพ์ชนก",
  );
  assert.equal(songs.results.every((item) => /พิง/.test(item.title)), true);
  assert.equal(songs.results.some((item) => item.title.includes("ตกม้า")), false);
  assert.equal(songs.allResults.some((item) => item.title.includes("ตกม้า")), true);
  assert.equal(songs.hiddenCount > 0, true);

  const karaoke = splitRankedResults(
    [
      { title: "พิง - นนท์ ธนนท์ คาราโอเกะ", author: "Karaoke", durationSec: 240 },
      { title: "โต๊ะริม - นนท์ ธนนท์ คาราโอเกะ", author: "Karaoke", durationSec: 243 },
      { title: "จำนน - นนท์ ธนนท์ คาราโอเกะ", author: "Karaoke", durationSec: 250 },
      { title: "ผิงไฟ คาราโอเกะ", author: "Karaoke", durationSec: 230 },
      { title: "ใจสั่งมา - LOSO คาราโอเกะ", author: "Karaoke", durationSec: 232 },
      { title: "ซมซาน - LOSO คาราโอเกะ", author: "Karaoke", durationSec: 240 },
      { title: "Ed Sheeran - Shape Of You (Karaoke)", author: "Karaoke", durationSec: 240 },
      { title: "Backstreet Boys - Shape Of My Heart (Karaoke)", author: "Karaoke", durationSec: 250 },
    ],
    "พิง",
    { karaoke: true },
  );
  assert.deepEqual(karaoke.results.map((item) => item.title), ["พิง - นนท์ ธนนท์ คาราโอเกะ"]);
  assert.equal(karaoke.allResults.some((item) => item.title.includes("โต๊ะริม")), true);

  const shape = splitRankedResults(
    [
      { title: "Ed Sheeran - Shape Of You (Karaoke)", author: "Karaoke", durationSec: 240 },
      { title: "Backstreet Boys - Shape Of My Heart (Karaoke)", author: "Karaoke", durationSec: 250 },
    ],
    "shape of you",
    { karaoke: true },
  );
  assert.equal(shape.results.some((item) => /shape of my heart/i.test(item.title)), false);
  assert.equal(shape.allResults.some((item) => /shape of my heart/i.test(item.title)), true);

  const jai = splitRankedResults(
    [
      { title: "ใจสั่งมา - LOSO คาราโอเกะ", author: "Karaoke", durationSec: 232 },
      { title: "ซมซาน - LOSO คาราโอเกะ", author: "Karaoke", durationSec: 240 },
    ],
    "ใจสั่งมา",
    { karaoke: true },
  );
  assert.equal(jai.results.some((item) => item.title.includes("ซมซาน")), false);
  assert.equal(jai.allResults.some((item) => item.title.includes("ซมซาน")), true);
});

test("artist search default keeps the artist anywhere in the title", () => {
  const split = splitRankedResults(
    [
      { title: "พิง - นนท์ ธนนท์ NONT TANONT คาราโอเกะ", author: "Karaoke", durationSec: 240 },
      { title: "จำนน - นนท์ ธนนท์ NONT TANONT คาราโอเกะ", author: "Karaoke", durationSec: 250 },
      { title: "โต๊ะริม คาราโอเกะ นนท์ ธนนท์", author: "Karaoke", durationSec: 243 },
      { title: "[KARAOKE] ใจลอย - NONT TANONT", author: "SINGTHAI", durationSec: 248 },
      { title: "คาราโอเกะ Undo - POP PONGKOOL", author: "GMM Karaoke", durationSec: 260 },
    ],
    "นนท์ ธนนท์",
    { karaoke: true },
  );
  assert.equal(split.results.some((item) => item.title.includes("พิง")), true);
  assert.equal(split.results.some((item) => item.title.includes("จำนน")), true);
  assert.equal(split.results.some((item) => item.title.includes("NONT TANONT")), true);
  assert.equal(split.results.some((item) => item.title.includes("Undo")), false);
  assert.equal(split.allResults.some((item) => item.title.includes("Undo")), true);
});

test("long compilations rank below a normal song", () => {
  const ranked = rankResults(
    [
      { title: "ใจสั่งมา รวมเพลงยาว", author: "Mix", durationSec: 2345 },
      { title: "ใจสั่งมา - LOSO", author: "LOSO", durationSec: 232 },
    ],
    "ใจสั่งมา",
  );
  assert.equal(ranked[0].durationSec, 232);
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
