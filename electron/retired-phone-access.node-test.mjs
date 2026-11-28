import assert from "node:assert/strict";
import { test } from "node:test";
import { installRetiredPhoneAccess, PHONE_ACCESS_RETIRED } from "./retired-phone-access.mjs";

test("retired remote access cannot be enabled through a native channel", () => {
  const handlers = new Map();
  const guarded = [];
  installRetiredPhoneAccess({
    ipcMain: { handle: (channel, handler) => handlers.set(channel, handler) },
    localOnly: (channel, handler) => { guarded.push(channel); return handler; },
  });
  const state = handlers.get("companion:state")();
  assert.equal(state.enabled, false);
  assert.equal(state.pairing, null);
  assert.deepEqual(state.devices, []);
  assert.ok(Object.values(state.routes).every(route => route.on === false));
  assert.equal(handlers.get("companion-account:state")().available, false);
  for (const [channel, handler] of handlers) {
    assert.ok(guarded.includes(channel));
    if (!channel.endsWith(":state")) assert.throws(() => handler({}, true, "stored-credential"), { message: PHONE_ACCESS_RETIRED });
  }
});
