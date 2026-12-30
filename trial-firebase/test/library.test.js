import test from "node:test";
import assert from "node:assert/strict";

const store = new Map();
globalThis.localStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => store.set(key, String(value)),
};

const library = await import("../public/js/library.js");

test("favorites and history persist and can be removed", () => {
  store.clear();
  const song = { videoId: "RXZ5X_LGX9Q", title: "ใจสั่งมา คาราโอเกะ", author: "GMM", karaoke: true };
  assert.equal(library.toggleFavorite(song), true);
  library.rememberHistory(song);
  assert.equal(library.listFavorites().length, 1);
  assert.equal(library.listHistory().length, 1);
  library.removeFavorite(song.videoId);
  library.removeHistory(song.videoId);
  assert.equal(library.listFavorites().length, 0);
  assert.equal(library.listHistory().length, 0);
});

test("saved queues keep order and recommendation seeds stay karaoke searches", () => {
  store.clear();
  library.rememberHistory({ videoId: "aaaaaaaaaaa", title: "พิง คาราโอเกะ", author: "นนท์", karaoke: true });
  const saved = library.saveQueueSnapshot("คืนนี้", [
    { videoId: "bbbbbbbbbbb", title: "เพลงสอง คาราโอเกะ", karaoke: true },
    { videoId: "ccccccccccc", title: "เพลงสาม คาราโอเกะ", karaoke: true },
  ]);
  assert.deepEqual(
    library.listSavedQueues()[0].songs.map((song) => song.videoId),
    ["bbbbbbbbbbb", "ccccccccccc"],
  );
  library.removeSavedQueue(saved.id);
  assert.equal(library.listSavedQueues().length, 0);
  const seeds = library.recommendationSeeds({ blockedTitles: ["พิง คาราโอเกะ"] });
  assert.ok(seeds.length >= 3);
  assert.ok(seeds.every((seed) => seed.query && seed.reason));
  assert.equal(seeds.some((seed) => library.sameSong(seed.query, "พิง")), false);
});

test("recommendation note and add labels follow history", () => {
  store.clear();
  assert.equal(library.recommendationNote(), "ยังไม่มีประวัติ จึงใช้คำค้นคาราโอเกะตั้งต้น ไม่ใช่อันดับความนิยม");
  assert.equal(library.libraryAddLabel("RXZ5X_LGX9Q", false), "เพิ่ม");
  library.rememberHistory({ videoId: "RXZ5X_LGX9Q", title: "ใจสั่งมา คาราโอเกะ", karaoke: true });
  assert.match(library.recommendationNote(), /เพลงโปรดและประวัติ/);
  assert.equal(library.libraryAddLabel("RXZ5X_LGX9Q", false), "เพิ่มอีกครั้ง");
  assert.equal(library.libraryAddLabel("RXZ5X_LGX9Q", true), "เพิ่มแล้ว");
  assert.equal(library.libraryAddLabel("otherSong01", false), "เพิ่ม");
});

test("recommendations keep different karaoke songs and drop tutorials or queued versions", () => {
  assert.equal(library.sameSong("คาราโอเกะ ใจสั่งมา - LOSO", "ใจสั่งมา เสกโลโซ คาราโอเกะ"), true);
  assert.equal(
    library.sameSong(
      "คาราโอเกะ ใจสั่งมา - LOSO",
      "ໃຈສັ່ງມາ ຄາລາໂອເກະ 2020 ใจสั่งมา คาราโอเกะ 2020",
    ),
    true,
  );
  assert.equal(library.isRecommendableKaraoke({ videoId: "aaaaaaaaaaa", title: "ใจสั่งมา คาราโอเกะ คอร์ดเพลง คีย์ G", karaoke: true }), false);
  assert.equal(
    library.isRecommendableKaraoke({
      videoId: "bbbbbbbbbbb",
      title: "ใจสั่งมา เสกโลโซ คาราโอเกะ Acoustic Version ผู้ชาย",
      karaoke: true,
    }),
    false,
  );
  assert.equal(
    library.isRecommendableKaraoke({
      videoId: "ggggggggggg",
      title: "คาราโอเกะ ใจสั่งมา - LOSO [ มีเสียงร้อง ]",
      karaoke: true,
    }),
    false,
  );
  assert.equal(
    library.isRecommendableKaraoke({
      videoId: "hhhhhhhhhhh",
      title: "ใจสั่งมา คาราโอเกะ(คีย์หญิง) เสก โลโซ",
      karaoke: true,
    }),
    false,
  );
  const picked = library.pickRecommendations(
    [
      { videoId: "ccccccccccc", title: "คาราโอเกะ ใจสั่งมา - LOSO", karaoke: true },
      { videoId: "ddddddddddd", title: "ใจสั่งมา เสกโลโซ คาราโอเกะ", karaoke: true },
      { videoId: "eeeeeeeeeee", title: "พิง คาราโอเกะ", karaoke: true },
      { videoId: "fffffffffff", title: "Shape of You Karaoke", karaoke: true },
    ],
    { blockedTitles: ["คาราโอเกะ ใจสั่งมา"], blockedVideoIds: [], limit: 6 },
  );
  assert.deepEqual(
    picked.map((item) => item.videoId),
    ["eeeeeeeeeee", "fffffffffff"],
  );
});
