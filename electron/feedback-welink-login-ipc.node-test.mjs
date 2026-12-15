import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { installFeedback } from "./feedback-ipc.mjs";

class Child extends EventEmitter {
  stdout = new PassThrough(); stderr = new PassThrough(); exitCode = null;
  constructor(pid) { super(); this.pid = pid; }
  close() { this.exitCode = 0; this.emit("close", 0); }
}
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "aibot-login-ipc-")), handlers = new Map(), children = [], stopped = [], external = [], events = [];
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  let authenticated = false, destroyed = false, available = true;
  const app = Object.assign(new EventEmitter(), { getPath: () => directory, getAppPath: () => directory, getVersion: () => "fixture" });
  const contents = Object.assign(new EventEmitter(), { isDestroyed: () => destroyed, send: (channel, state) => events.push({ channel, state }) });
  const event = { sender: contents, trusted: true };
  installFeedback({ app, ipcMain: { handle: (name, action) => handlers.set(name, action) },
    cli: { resolve: () => available ? "fixture.exe" : undefined, refresh: async () => {} },
    installer: { snapshot: () => ({ phase: "idle" }), install: async () => { available = true; return { phase: "done" }; } },
    welink: { auth: async () => ({ state: authenticated ? "ready" : "required", message: "fixture status" }) },
    loginOptions: { spawn: () => { const child = new Child(100 + children.length); children.push(child); return child; }, stop: child => { stopped.push(child.pid); child.close(); }, terminal: async exe => external.push(exe) },
    shell: { openExternal: async url => external.push(url) },
    network: { read: async () => ({ company: true, online: false, checkedAt: Date.now() }) }, allowed: source => source.trusted === true,
  });
  const invoke = (name, ...args) => handlers.get("feedback:" + name)(event, ...args);
  t.after(() => invoke("cancel-login"));
  return { app, handlers, contents, invoke, children, stopped, external, events, ready() { authenticated = true; }, missing() { available = false; }, destroy() { destroyed = true; contents.emit("destroyed"); } };
}
const settle = () => new Promise(resolve => setImmediate(resolve));

test("login IPC preserves the trusted-window boundary and never starts automatically", async t => {
  const f = fixture(t);
  for (const name of ["check-login", "login", "cancel-login", "login-url", "login-terminal"]) await assert.rejects(f.handlers.get("feedback:" + name)({ trusted: false }), /local window/);
  await f.invoke("delivery"); assert.equal(f.children.length, 0);
  assert.equal((await f.invoke("check-login")).phase, "required"); assert.equal(f.children.length, 0);
});

test("active login blocks tool changes and sending; browser fallback uses only the parsed HTTPS URL", async t => {
  const f = fixture(t), start = f.invoke("login");
  f.children[0].stdout.write("Waiting for scan\nhttps://example.test/sign-in");
  assert.equal((await start).phase, "waiting");
  for (const name of ["pick-cli", "choose-cli", "reset-cli", "install-cli"]) await assert.rejects(f.invoke(name), /welinkLogin.busy/);
  await assert.rejects(f.invoke("send", "unused", "welink"), /welinkLogin.busy/);
  await f.invoke("login-url"); assert.deepEqual(f.external, ["https://example.test/sign-in"]);
  assert.equal((await f.invoke("login-terminal")).phase, "external"); assert.deepEqual(f.stopped, [100]);
  f.ready(); assert.equal((await f.invoke("check-login")).phase, "ready");
  assert.equal(f.events.at(-1).channel, "feedback:login-state");
});

test("closing the owning window ends only its login and discards late output", async t => {
  const f = fixture(t), start = f.invoke("login");
  f.children[0].stdout.write("Waiting for scan\nhttps://example.test/sign-in"); await start;
  f.destroy(); await settle(); assert.deepEqual(f.stopped, [100]);
  const count = f.events.length; f.children[0].stdout.write("Scan successful");
  assert.equal(f.events.length, count);
});

test("app exit cancels the managed login process", async t => {
  const f = fixture(t), start = f.invoke("login");
  f.children[0].stdout.write("Waiting for scan\nhttps://example.test/sign-in"); await start;
  f.app.emit("before-quit"); await settle(); assert.deepEqual(f.stopped, [100]);
});

test("installation checks existing sign-in without automatically requesting a QR", async t => {
  const f = fixture(t); f.missing(); f.ready();
  await f.invoke("install-cli"); await settle();
  assert.equal((await f.invoke("delivery")).login.phase, "ready"); assert.equal(f.children.length, 0);
});
