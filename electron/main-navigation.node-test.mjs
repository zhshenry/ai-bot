import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";
import { isCloudHomeEntry } from "./cloud-home.mjs";

test("a navigation retires the launch recovery, except the recovery's own", async () => {
  const source = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
  const start = source.indexOf("function navigateMainWindow(");
  assert.ok(start > 0);
  const close = /\r?\n\}\r?\n/.exec(source.slice(start)); // a Windows checkout ends lines with \r\n
  const end = start + close.index + close[0].length;
  const calls = [];
  const context = vm.createContext({
    homeWindow: { cancel: () => calls.push("cancel") },
    mainWindow: { isDestroyed: () => false, loadURL: async (url) => { calls.push(`load:${url}`); } },
  });
  vm.runInContext(`${source.slice(start, end)}; this.navigateMainWindow = navigateMainWindow;`, context);
  await context.navigateMainWindow("https://studio.example.test/");
  assert.deepEqual(calls, ["cancel", "load:https://studio.example.test/"], "a place opened on purpose takes the window back");
  calls.length = 0;
  await context.navigateMainWindow("https://garage.example.test/", true);
  assert.deepEqual(calls, ["load:https://garage.example.test/"], "the recovery's own way back is not a choice");
});

function savedHomeChoice(open = async () => {}) {
  const source = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
  const start = source.indexOf("async function switchEnvironment("), end = source.indexOf("\nfunction createLocalEnvironment(", start);
  assert.ok(start > 0 && end > start);
  const calls = [], origin = "https://cloud.example.test";
  const context = vm.createContext({
    LOCAL_ID: "local", environmentsState: { activeId: "local", environments: [{ id: "saved-home", name: "My Cloud", origin }] },
    cleanWorkspace: { profile: () => null }, rememberedHome: null,
    homeWindow: { cloudOrigin: () => null, cancel: () => calls.push("cancel") },
    homePlaces: { remember: value => calls.push(`remember:${value}`) },
    cloudAccount: { homeTarget: () => ({ origin }), state: () => ({}) }, isCloudHomeEntry,
    showHome: async options => { calls.push(`home:${options.place}`); await open(); },
    slog: line => calls.push(`log:${line}`),
    navigateMainWindow: async () => calls.push("navigate"),
  });
  vm.runInContext(`${source.slice(start, end)}; this.switchEnvironment = switchEnvironment;`, context);
  return { calls, choose: id => context.switchEnvironment(id) };
}

test("a saved own-cloud entry uses the current home-window router", async () => {
  const fixture = savedHomeChoice();
  await fixture.choose("saved-home");
  assert.deepEqual(fixture.calls, ["remember:null", "cancel", "home:cloud"]);
});

test("a home-window refusal cannot fall through to a separate navigation", async () => {
  const fixture = savedHomeChoice(async () => { throw new Error("fixture home refused"); });
  await assert.rejects(fixture.choose("saved-home"), /fixture home refused/);
  assert.deepEqual(fixture.calls, ["remember:null", "cancel", "home:cloud"]);
});

test("an unknown saved entry never opens a place", async () => {
  const fixture = savedHomeChoice();
  await fixture.choose("missing");
  assert.deepEqual(fixture.calls, []);
});
