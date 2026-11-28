import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import test from "node:test";
import { installTalk } from "./talk-main.mjs";

function fixture(windowsSpeech) {
  const handlers = new Map(), calls = [], guards = new Map();
  const sender = new EventEmitter(), win = { webContents: { send: (...args) => calls.push(args) } };
  const api = installTalk({
    ipcMain: { handle: (name, fn) => handlers.set(name, fn) },
    localOnly: (name, fn) => { guards.set(name, "localOnly"); return fn; },
    localOrHome: (name, fn) => { guards.set(name, "localOrHome"); return fn; },
    BrowserWindow: { fromWebContents: () => win }, windowsSpeech,
    speech: { start: (...args) => calls.push(["start", ...args]), stop: (...args) => calls.push(["stop", ...args]), finish: (...args) => calls.push(["finish", ...args]), busy: () => false },
  });
  return { handlers, calls, guards, sender, win, api, event: { sender } };
}

test("Windows dictation remains guarded and routes start, finish and stop to its owning window", () => {
  const f = fixture(true);
  for (const name of ["speech:start", "speech:finish", "speech:stop"]) assert.equal(f.guards.get(name), "localOnly");
  f.handlers.get("speech:start")(f.event, { endpointMs: 800 });
  f.handlers.get("speech:finish")(f.event); f.handlers.get("speech:stop")(f.event);
  assert.deepEqual(f.calls.map(x => x[0]), ["start", "finish", "stop"]);
  assert.equal(f.calls[0][1], f.win);
});

test("hosts without the native recognizer report unsupported without starting a helper", () => {
  const f = fixture(false); f.handlers.get("speech:start")(f.event, {});
  assert.deepEqual(f.calls, [["speech:end", { code: 2, reason: "unsupported-platform" }]]);
  assert.equal(f.handlers.has("talk-shortcut:state"), false);
});

test("call presence clears when its renderer is destroyed", () => {
  const f = fixture(false); assert.equal(f.guards.get("call:active"), "localOrHome");
  f.handlers.get("call:active")(f.event, true); assert.equal(f.api.busy(), true);
  f.sender.emit("destroyed"); assert.equal(f.api.busy(), false);
});
