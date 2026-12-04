import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readUpdatePreferences, saveUpdatePreferences } from "./update-preferences.mjs";

test("this device opts in explicitly, retains its choice, and fails closed on damaged preferences", t => {
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-update-preferences-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  assert.deepEqual(readUpdatePreferences(directory), { autoUpdate: true, allowPrerelease: false });
  saveUpdatePreferences(directory, { autoUpdate: true, allowPrerelease: true });
  assert.deepEqual(readUpdatePreferences(directory), { autoUpdate: true, allowPrerelease: true });
  saveUpdatePreferences(directory, { autoUpdate: false, allowPrerelease: false });
  assert.deepEqual(readUpdatePreferences(directory), { autoUpdate: false, allowPrerelease: false });
  for (const bytes of ['{"allowPrerelease":"true"}', '{"allowPrerelease":1}', "broken", "null"]) {
    writeFileSync(join(directory, "update-preferences.json"), bytes);
    assert.deepEqual(readUpdatePreferences(directory), { autoUpdate: true, allowPrerelease: false });
  }
  assert.throws(() => saveUpdatePreferences(directory, "true"), TypeError);
  assert.equal(readFileSync(join(directory, "update-preferences.json"), "utf8"), "null");
});

test("old device preferences keep automatic updates enabled and the two choices persist independently", t => {
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-update-preferences-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, "update-preferences.json"), JSON.stringify({ allowPrerelease: true }));
  assert.deepEqual(readUpdatePreferences(directory), { autoUpdate: true, allowPrerelease: true });
  saveUpdatePreferences(directory, { ...readUpdatePreferences(directory), autoUpdate: false });
  assert.deepEqual(readUpdatePreferences(directory), { autoUpdate: false, allowPrerelease: true });
  saveUpdatePreferences(directory, { ...readUpdatePreferences(directory), allowPrerelease: false });
  assert.deepEqual(readUpdatePreferences(directory), { autoUpdate: false, allowPrerelease: false });
  assert.throws(() => saveUpdatePreferences(directory, { autoUpdate: "false", allowPrerelease: false }), TypeError);
  assert.deepEqual(readUpdatePreferences(directory), { autoUpdate: false, allowPrerelease: false });
});
