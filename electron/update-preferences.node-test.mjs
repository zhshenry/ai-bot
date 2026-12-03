import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { readUpdatePreferences, saveUpdatePreferences } from "./update-preferences.mjs";

test("this device opts in explicitly, retains its choice, and fails closed on damaged preferences", t => {
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-update-preferences-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  assert.deepEqual(readUpdatePreferences(directory), { allowPrerelease: false });
  saveUpdatePreferences(directory, true);
  assert.deepEqual(readUpdatePreferences(directory), { allowPrerelease: true });
  saveUpdatePreferences(directory, false);
  assert.deepEqual(readUpdatePreferences(directory), { allowPrerelease: false });
  for (const bytes of ['{"allowPrerelease":"true"}', '{"allowPrerelease":1}', "broken", "null"]) {
    writeFileSync(join(directory, "update-preferences.json"), bytes);
    assert.deepEqual(readUpdatePreferences(directory), { allowPrerelease: false });
  }
  assert.throws(() => saveUpdatePreferences(directory, "true"), TypeError);
  assert.equal(readFileSync(join(directory, "update-preferences.json"), "utf8"), "null");
});
