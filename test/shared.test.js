import test from "node:test";
import assert from "node:assert/strict";
import { isNewerRoomState } from "../public/js/shared.js";

test("polling does not replace a newer room state with an older one", () => {
  assert.equal(isNewerRoomState(200, { updatedAt: 150 }), false);
  assert.equal(isNewerRoomState(200, { updatedAt: 200 }), true);
  assert.equal(isNewerRoomState(200, { updatedAt: 250 }), true);
});
