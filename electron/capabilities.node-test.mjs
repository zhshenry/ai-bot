import assert from "node:assert/strict";
import { test } from "node:test";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { desktopCapabilities } = require("./capabilities.cjs");

test("a remote server's page is told this computer offers no screen, voice or local control", () => {
  const local = desktopCapabilities({ platform: "win32", env: { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" }, packaged: true, localConnection: { status: "ready", enabled: true, mode: "embedded", socketPath: "fixture", mcpCommand: "fixture", mcpArgs: ["mcp"], mcpEnv: {} } });
  const remote = desktopCapabilities({ platform: "win32", env: { DISPLAY: ":0", XDG_SESSION_TYPE: "x11" }, packaged: true, localConnection: { status: "ready", enabled: true, mode: "embedded", socketPath: "fixture", mcpCommand: "fixture", mcpArgs: ["mcp"], mcpEnv: {} }, remote: true });
  assert.equal(local.remote, false);
  assert.equal(local.dictation.available, true);
  assert.equal(local.localComputer.available, true);
  assert.equal(remote.remote, true);
  assert.deepEqual(remote.screenPreview, { available: false, interaction: "none", reasonCode: "remote-server" });
  assert.equal(remote.dictation.available, false);
  assert.equal(remote.dictation.reasonCode, "remote-server");
  assert.equal(remote.localComputer.available, false);
  assert.equal(remote.localComputer.enabled, false);
  assert.equal(remote.localComputer.reasonCode, "remote-server");
  assert.equal(remote.host.platform, "win32");
  assert.equal(remote.host.homeDir, "");
  assert.notEqual(local.host.homeDir, "");
});
