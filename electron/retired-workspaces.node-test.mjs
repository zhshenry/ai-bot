import assert from "node:assert/strict";
import test from "node:test";
import { installRetiredWorkspaceIpc } from "./retired-workspaces.mjs";

test("old native workspace and lending commands cannot execute their handlers", () => {
  const handlers = new Map();
  const ipcMain = { handle: (channel, handler) => handlers.set(channel, handler) };
  installRetiredWorkspaceIpc(ipcMain, id => ["local", "profile-1"].includes(id));
  const calls = [];
  const retired = ["sharing:save", "sharing:resume", "lend:set", "cloud-account:connect", "cloud-send:run", "team-move:begin", "one-home:retry", "own-home:start", "two-places:accept", "organization:begin", "accounts:add-start", "places-together:set", "workspaces:probe", "workspaces:add", "workspaces:make-home", "home:sign-in"];
  const current = ["desktop:screenshot", "browser:open", "island:settings", "updater:check", "backup:export", "home:state", "environments:switch", "workspaces:open", "rail:open"];
  for (const channel of [...retired, ...current]) ipcMain.handle(channel, (_event, ...args) => { calls.push(channel); return args; });
  for (const channel of retired) assert.throws(() => handlers.get(channel)({}, true), /no longer available/);
  for (const channel of ["environments:switch", "workspaces:open", "rail:open"]) {
    assert.throws(() => handlers.get(channel)({}, "stored-cloud-id"), /no longer available/);
    assert.deepEqual(handlers.get(channel)({}, "profile-1"), ["profile-1"]);
  }
  for (const channel of current.slice(0, 6)) assert.doesNotThrow(() => handlers.get(channel)({}));
  assert.ok(retired.every(channel => !calls.includes(channel)));
});
