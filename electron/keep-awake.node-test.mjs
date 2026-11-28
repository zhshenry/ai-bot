import assert from "node:assert/strict";
import test from "node:test";

import { reachableForKeepAwake } from "./keep-awake.mjs";

test("Keep this computer awake applies while its existing phone link runs without errors", () => {
  assert.equal(reachableForKeepAwake({ enabled: true }, { on: false }), true);
  assert.equal(reachableForKeepAwake({ enabled: false }, { on: true }), false, "a removed share never holds this computer awake");
  assert.equal(reachableForKeepAwake({ enabled: true, error: "port in use" }, { on: true }), false);
  assert.equal(reachableForKeepAwake({ enabled: true, error: "port in use" }, { on: false }), false);
  assert.equal(reachableForKeepAwake({ enabled: false }, { on: false }), false);
  assert.equal(reachableForKeepAwake({ enabled: false }, undefined), false);
});
