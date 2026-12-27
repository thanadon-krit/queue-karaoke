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
  const seeds = library.recommendationSeeds();
  assert.ok(seeds.length >= 1);
  assert.ok(seeds.every((seed) => seed.query && seed.reason));
  assert.ok(seeds.some((seed) => /พิง/.test(seed.query)));
});
