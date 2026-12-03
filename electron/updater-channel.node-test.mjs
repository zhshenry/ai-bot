import assert from "node:assert/strict";
import test from "node:test";
import { deferred, downloadInto, harness, settle } from "./updater-test-fixture.mjs";

test("changing channel discards a staged update before checking and never enables downgrades", async () => {
  const h = harness();
  await downloadInto(h);
  assert.deepEqual(h.coordinator.installable(), { version: "2.0.0" });
  let installs = 0;
  h.updater.quitAndInstall = () => { installs++; };
  h.updater.checkForUpdates = async () => h.updater.emit("update-not-available");
  const changing = h.coordinator.changeChannel(false);
  h.coordinator.install();
  assert.equal(installs, 0);
  assert.equal(h.coordinator.installable(), null);
  await changing;
  assert.equal(h.getState().status, "idle");
  assert.equal(h.getState().version, undefined);
  assert.equal(h.updater.allowPrerelease, false);
  assert.equal(h.updater.allowDowngrade, false);
  h.coordinator.install();
  assert.equal(installs, 0);
});

test("a channel change cancels the SDK token and ignores late download events and failures", async () => {
  const oldDownload = deferred();
  let cancelled = 0;
  const token = { cancel: () => { cancelled++; } };
  const h = harness({ createCancellationToken: () => token });
  h.updater.checkForUpdates = async () => {
    h.updater.emit("update-available", { version: "2.0.0" });
  };
  h.updater.downloadUpdate = actual => { assert.equal(actual, token); return oldDownload.promise; };
  await h.coordinator.check();
  h.updater.checkForUpdates = async () => h.updater.emit("update-not-available");
  const changing = h.coordinator.changeChannel(false);
  assert.equal(cancelled, 1);
  h.updater.emit("download-progress", { percent: 100 });
  h.updater.emit("update-downloaded", { version: "2.0.0" });
  h.updater.emit("error", new Error("old download cancelled"));
  oldDownload.reject(new Error("old download cancelled"));
  await changing;
  assert.equal(h.getState().status, "idle");
  assert.equal(h.coordinator.installable(), null);
  assert.equal(h.getState().changingChannel, false);
  assert.equal(h.states.some(state => state.status === "error"), false);
});

test("a late check from the old channel cannot start a download after opting out", async () => {
  const h = harness();
  const pending = deferred();
  let downloads = 0, checks = 0;
  h.updater.downloadUpdate = () => { downloads++; return []; };
  h.updater.checkForUpdates = () => {
    checks++;
    if (checks === 1) return pending.promise;
    assert.equal(h.updater.allowPrerelease, false);
    h.updater.emit("update-not-available");
  };
  void h.coordinator.check();
  const changing = h.coordinator.changeChannel(false);
  h.updater.emit("update-available", { version: "3.0.0" });
  pending.resolve({ isUpdateAvailable: true });
  await changing;
  assert.equal(downloads, 0);
  assert.equal(checks, 2);
});

test("changing to preview still downloads a formal update and refuses changes once installation starts", async () => {
  const h = harness();
  let installs = 0;
  h.updater.quitAndInstall = () => { installs++; };
  h.updater.checkForUpdates = async () => {
    assert.equal(h.updater.allowPrerelease, true);
    h.updater.emit("update-available", { version: "2.0.0" });
  };
  h.updater.downloadUpdate = async () => {
    h.updater.emit("update-downloaded", { version: "2.0.0" });
    return ["fixture.exe"];
  };
  await h.coordinator.changeChannel(true);
  await settle();
  assert.deepEqual(h.coordinator.installable(), { version: "2.0.0" });
  h.coordinator.install();
  assert.equal(installs, 1);
  assert.throws(() => h.coordinator.changeChannel(false), /already running/);
});
