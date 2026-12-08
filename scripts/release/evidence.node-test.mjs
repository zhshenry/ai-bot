import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { checkEvidence } from "./check-evidence.mjs";
function fixture(t) { const root = mkdtempSync(join(tmpdir(), "ai-bot-evidence-")); t.after(() => rmSync(root, { recursive: true, force: true })); mkdirSync(join(root, "evidence")); return root; }
test("bounded real evidence files are accepted while release assets are refused", t => {
  const root = fixture(t), dir = join(root, "evidence"); writeFileSync(join(dir, "report.json"), "{}"); assert.equal(checkEvidence(dir, root), 2);
  writeFileSync(join(dir, "installer.exe"), "fixture"); assert.throws(() => checkEvidence(dir, root), /Unexpected evidence/);
});
test("a real filesystem link cannot leak files through the artifact directory", t => {
  const root = fixture(t), outside = join(root, "outside"), file = join(outside, "private.txt");
  mkdirSync(outside); writeFileSync(file, "outside evidence");
  try { symlinkSync(file, join(root, "evidence/leak.txt"), "file"); }
  catch (error) {
    if (process.platform !== "win32" || error.code !== "EPERM" || process.env.CI) throw error;
    symlinkSync(outside, join(root, "evidence/leak"), "junction");
    t.diagnostic("Local Windows file-symlink permission unavailable; real internal directory junction rejection verified. CI still requires the file symlink.");
  }
  assert.throws(() => checkEvidence(join(root, "evidence"), root), /symbolic link|junction/);
});
test("a real parent junction or symlink is rejected before enumerating its target", t => {
  const root = fixture(t); mkdirSync(join(root, "outside")); writeFileSync(join(root, "outside/private.txt"), "fixture");
  symlinkSync(join(root, "outside"), join(root, "linked"), process.platform === "win32" ? "junction" : "dir");
  assert.throws(() => checkEvidence(join(root, "linked"), root), /symbolic link|junction/);
});
