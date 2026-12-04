import assert from "node:assert/strict";
import test from "node:test";
import { deferred, downloadInto, found, harness, settle } from "./updater-test-fixture.mjs";

test("disabled automatic updates do not check, while a manual check still downloads and waits for installation", async () => {
  const h = harness({ autoUpdate: false });
  let checks = 0, downloads = 0, installs = 0;
  h.updater.checkForUpdates = async () => { checks++; h.updater.emit("update-available", { version: "2.0.0" }); };
  h.updater.downloadUpdate = async () => { downloads++; h.updater.emit("update-downloaded", { version: "2.0.0" }); return ["fixture.exe"]; };
  h.updater.quitAndInstall = () => { installs++; };
  await h.coordinator.check();
  assert.equal(checks, 0);
  assert.equal(downloads, 0);
  await h.coordinator.check(true);
  await settle();
  assert.equal(checks, 1);
  assert.equal(downloads, 1);
  assert.equal(installs, 0);
  assert.deepEqual(h.coordinator.installable(), { version: "2.0.0" });
  h.coordinator.install();
  assert.equal(installs, 1);
  assert.throws(() => h.coordinator.setAutomaticUpdates(true), /already running/);
  assert.throws(() => h.coordinator.setAutomaticUpdates(false), /already running/);
});

test("turning automatic updates off waits for an old check and rejects its late results", async () => {
  const h = harness();
  const pending = deferred();
  let checks = 0, downloads = 0;
  h.updater.checkForUpdates = () => { checks++; return pending.promise; };
  h.updater.downloadUpdate = () => { downloads++; return []; };
  void h.coordinator.check();
  const changing = h.coordinator.setAutomaticUpdates(false);
  assert.equal(h.getState().status, "idle");
  assert.equal(h.getState().changingChannel, true);
  h.updater.emit("update-available", { version: "2.0.0" });
  pending.resolve();
  await changing;
  await h.coordinator.check();
  h.updater.emit("update-available", { version: "3.0.0" });
  h.updater.emit("update-not-available");
  assert.equal(checks, 1);
  assert.equal(downloads, 0);
  assert.equal(h.getState().checked, false);
  assert.equal(h.coordinator.installable(), null);
});

test("turning automatic updates off cancels the SDK download and cannot stage its late bytes", async () => {
  const oldDownload = deferred();
  let cancelled = 0;
  const token = { cancel: () => { cancelled++; } };
  const h = harness({ createCancellationToken: () => token });
  h.updater.downloadUpdate = actual => { assert.equal(actual, token); return oldDownload.promise; };
  await found(h);
  const changing = h.coordinator.setAutomaticUpdates(false);
  assert.equal(cancelled, 1);
  h.updater.emit("download-progress", { percent: 100 });
  h.updater.emit("update-downloaded", { version: "2.0.0" });
  h.updater.emit("error", new Error("cancelled old automatic download"));
  oldDownload.reject(new Error("cancelled old automatic download"));
  await changing;
  h.updater.emit("update-downloaded", { version: "2.0.0" });
  assert.equal(h.getState().status, "idle");
  assert.equal(h.coordinator.installable(), null);
  assert.equal(h.states.some(state => state.status === "error"), false);
});

test("turning automatic updates off revokes a staged installer", async () => {
  const h = harness();
  await downloadInto(h);
  let installs = 0;
  h.updater.quitAndInstall = () => { installs++; };
  await h.coordinator.setAutomaticUpdates(false);
  h.coordinator.install();
  assert.equal(installs, 0);
  assert.equal(h.coordinator.installable(), null);
});

test("changing preview preference while automatic updates are off waits for a manual check", async () => {
  const h = harness({ autoUpdate: false });
  let checks = 0;
  h.updater.checkForUpdates = async () => { checks++; h.updater.emit("update-not-available"); };
  await h.coordinator.changeChannel(true);
  assert.equal(h.updater.allowPrerelease, true);
  assert.equal(h.updater.allowDowngrade, false);
  assert.equal(checks, 0);
  await h.coordinator.check(true);
  assert.equal(checks, 1);
  await h.coordinator.setAutomaticUpdates(true);
  assert.equal(checks, 2);
  await h.coordinator.check();
  assert.equal(checks, 3);
});

test("enabling automatic updates preserves an update obtained with an explicit manual check", async () => {
  const h = harness({ autoUpdate: false });
  h.updater.downloadUpdate = async () => { h.updater.emit("update-downloaded", { version: "2.0.0" }); return ["fixture.exe"]; };
  await found(h, { manual: true });
  await settle();
  h.updater.checkForUpdates = async () => h.updater.emit("update-not-available");
  await h.coordinator.setAutomaticUpdates(true);
  assert.deepEqual(h.coordinator.installable(), { version: "2.0.0" });
});
