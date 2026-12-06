import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

assert.equal(process.platform, "win32");
const runner = resolve(process.argv[2]);
const directory = realpathSync.native(mkdtempSync(join(tmpdir(), "ai-bot-file-guard-")));
const target = join(directory, "document.txt"), manifest = join(directory, "action.json");
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
try {
  writeFileSync(target, "original fixture");
  const snapshot = () => {
    const stat = statSync(target, { bigint: true });
    return { expected_sha256: hash(readFileSync(target)), expected_file_id: String(stat.ino), expected_device_id: String(stat.dev) };
  };
  const run = (operation, expected) => {
    writeFileSync(manifest, JSON.stringify({ operation, path: target, ...expected, content_base64: Buffer.from("updated fixture").toString("base64") }));
    return spawnSync(runner, ["--file-action", manifest], { encoding: "utf8", windowsHide: true });
  };
  const original = snapshot(), written = run("write", original);
  assert.equal(written.status, 0, written.stderr);
  assert.equal(JSON.parse(written.stdout).ok, true);
  assert.equal(readFileSync(target, "utf8"), "updated fixture");
  const conflict = run("delete", original);
  assert.equal(conflict.status, 125);
  assert.match(conflict.stderr, /file changed before execution/i);
  assert.equal(readFileSync(target, "utf8"), "updated fixture");
  const deleted = run("delete", snapshot());
  assert.equal(deleted.status, 0, deleted.stderr);
  assert.equal(JSON.parse(deleted.stdout).ok, true);
  assert.equal(existsSync(target), false);
  console.log(JSON.stringify({ status: "passed", runnerSha256: hash(readFileSync(runner)), checks: ["protected write", "stale-content deletion refused", "protected delete"] }));
} finally {
  rmSync(directory, { recursive: true, force: true });
}
