import assert from "node:assert/strict";
import path from "node:path";
import { test } from "node:test";
import { minimalCloudflaredEnvironment, resolveCloudflaredBinary, stagedCloudflaredPath } from "./cloudflared-environment.mjs";

test("cloudflared inherits only OS plumbing and cannot inherit account or proxy credentials", () => {
  const environment = { Path: "safe-bin", SystemRoot: "Windows", TEMP: "temp", HOME: "private", CF_API_TOKEN: "secret", TUNNEL_TOKEN: "secret", HTTPS_PROXY: "https://user:secret@proxy.test", OPENAI_API_KEY: "secret" };
  assert.deepEqual(minimalCloudflaredEnvironment(environment, "win32"), { Path: "safe-bin", SystemRoot: "Windows", TEMP: "temp" });
  assert.deepEqual(minimalCloudflaredEnvironment(environment, "linux"), { Path: "safe-bin" });
});

test("packaged migration uses only its bundled binary, even if a developer override exists", () => {
  const resourcesPath = path.resolve("fixture-resources");
  const bundled = path.join(resourcesPath, "cloudflared", "cloudflared.exe");
  const input = { isPackaged: true, resourcesPath, platform: "win32", environment: { AI_BOT_CLOUDFLARED_PATH: path.resolve("untrusted.exe") } };
  assert.equal(resolveCloudflaredBinary({ ...input, exists: file => file === bundled }), bundled);
  assert.equal(resolveCloudflaredBinary({ ...input, exists: () => false }), null);
});

test("development refuses relative overrides and relative PATH entries", () => {
  const appPath = path.resolve("fixture-app");
  assert.equal(resolveCloudflaredBinary({ appPath, environment: { AI_BOT_CLOUDFLARED_PATH: "relative.exe" }, exists: () => true }), null);
  const staged = stagedCloudflaredPath({ appPath, platform: "linux", arch: "x64" });
  assert.equal(resolveCloudflaredBinary({ appPath, platform: "linux", arch: "x64", environment: {}, exists: file => file === staged }), staged);
  assert.equal(resolveCloudflaredBinary({ appPath, platform: "linux", environment: { PATH: "relative:.:" }, exists: file => !file.includes(".aibot-scratch") }), null);
});
