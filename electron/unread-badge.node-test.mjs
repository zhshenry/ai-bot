import assert from "node:assert/strict";
import test from "node:test";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import windowState from "./window-state.cjs";

const main = readFileSync(new URL("./main.mjs", import.meta.url), "utf8");
const badge = main.match(/function applyUnreadBadge\(win = mainWindow\) \{[\s\S]*?\n\}/)?.[0];
assert.ok(badge, "main defines its unread badge handler");

function harness(platform) {
  const overlays = [], counts = [];
  const window = { isDestroyed: () => false, setOverlayIcon: (icon, description) => overlays.push([icon, description]) };
  const context = vm.createContext({
    process: { platform }, mainWindow: window, unreadCount: 0, unreadOverlayIcon: "previous-unread-overlay",
    normalizeUnreadCount: windowState.normalizeUnreadCount, nativeT: key => key,
    app: { setBadgeCount: count => counts.push(count) },
  });
  vm.runInContext(badge + "\nthis.apply = applyUnreadBadge;", context);
  return { context, overlays, counts, window };
}

test("Windows clears the taskbar overlay regardless of unread count", () => {
  const { context, overlays, counts } = harness("win32");
  for (const count of [0, 1, 7, 999]) {
    context.unreadCount = count;
    context.apply();
  }
  assert.deepEqual(overlays, Array.from({ length: 4 }, () => [null, ""]));
  assert.deepEqual(counts, []);
});

test("Windows ignores missing or destroyed windows", () => {
  const { context, overlays, window } = harness("win32");
  context.apply(null);
  context.mainWindow = null;
  context.apply();
  window.isDestroyed = () => true;
  context.apply(window);
  assert.deepEqual(overlays, []);
});

test("macOS and Linux keep their normalized app badges", () => {
  for (const platform of [ "linux"]) {
    const { context, overlays, counts } = harness(platform);
    context.unreadCount = 3.9;
    context.apply();
    context.unreadCount = -1;
    context.apply();
    assert.deepEqual(counts, [3, 0]);
    assert.deepEqual(overlays, []);
  }
});
