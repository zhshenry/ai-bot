import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
const start = source.indexOf("function desktopDataDir() {");
const end = source.indexOf("async function stopUtilityServer(", start);
assert.ok(start >= 0 && end > start);
function resolveDataDir(env = {}) {
  return vm.runInNewContext(source.slice(start, end) + "; desktopDataDir()", {
    path, app: { getPath: () => "/fixture/home" }, process: { env },
    fs: { existsSync: () => { throw new Error("Default folder selection must not inspect legacy data"); } },
  });
}

test("desktop startup defaults to .aibot without inspecting older data folders", () => {
  assert.equal(resolveDataDir(), path.join("/fixture/home", ".aibot"));
  assert.equal(resolveDataDir({ OMB_DATA_DIR: "", AI_BOT_DATA_DIR: "", ONOBOT_DATA_DIR: "" }), path.join("/fixture/home", ".aibot"));
});

test("explicit desktop data directories retain precedence", () => {
  assert.equal(resolveDataDir({ OMB_DATA_DIR: "/fixture/first", AI_BOT_DATA_DIR: "/fixture/second", ONOBOT_DATA_DIR: "/fixture/third" }), "/fixture/first");
  assert.equal(resolveDataDir({ AI_BOT_DATA_DIR: "/fixture/second", ONOBOT_DATA_DIR: "/fixture/third" }), "/fixture/second");
  assert.equal(resolveDataDir({ ONOBOT_DATA_DIR: "/fixture/third" }), "/fixture/third");
});
