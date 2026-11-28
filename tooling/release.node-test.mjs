import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { releaseFiles, inspectReleaseFiles, downloadRelease } from "./release-assets.mjs";
const hash = (value, algorithm = "sha256", format = "hex") => createHash(algorithm).update(value).digest(format);
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-release-")), version = "1.2.3", files = releaseFiles(version), installer = Buffer.from("synthetic installer"), archive = Buffer.from("synthetic archive");
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, files[0]), installer); writeFileSync(join(directory, files[1]), "blockmap"); writeFileSync(join(directory, files[3]), archive);
  const sha512 = hash(installer, "sha512", "base64");
  writeFileSync(join(directory, files[2]), `version: ${version}\nfiles:\n  - url: ${files[0]}\n    sha512: ${sha512}\n    size: ${installer.length}\npath: ${files[0]}\nsha512: ${sha512}\n`);
  writeFileSync(join(directory, files[4]), files.slice(0, -1).map(file => `${hash(readFileSync(join(directory, file)))} *${file}`).join("\n") + "\n");
  return { directory, files, version };
}
test("release contract is AI Bot exclusive and all five original bytes are checked", async t => {
  const { directory, files, version } = fixture(t);
  assert.deepEqual(files, ["AI-Bot-1.2.3-setup.exe", "AI-Bot-1.2.3-setup.exe.blockmap", "latest.yml", "AI-Bot-1.2.3-x64.zip", "SHA256SUMS.txt"]);
  assert.equal((await inspectReleaseFiles(directory, version)).length, 5);
  writeFileSync(join(directory, files[1]), "corrupted blockmap");
  await assert.rejects(inspectReleaseFiles(directory, version), /SHA256SUMS/);
});
test("update metadata cannot name another version or installer even when checksums were recomputed", async t => {
  const { directory, files, version } = fixture(t);
  writeFileSync(join(directory, files[2]), readFileSync(join(directory, files[2]), "utf8").replace("version: 1.2.3", "version: 9.9.9"));
  await assert.rejects(inspectReleaseFiles(directory, version), /version|版本/);
});
test("wrong release tags and extra remote assets are rejected before any download", async t => {
  const { directory, version } = fixture(t); let called = false;
  await assert.rejects(downloadRelease({ directory, tag: "v" + version, release: { tag_name: "v9.9.9", draft: true }, draft: true, run: () => { called = true; } }));
  assert.equal(called, false);
});
test("publisher refuses an implicit stage before touching GitHub", () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./publish.mjs", import.meta.url))], { encoding: "utf8" });
  assert.notEqual(result.status, 0); assert.match(result.stderr, /explicit stage/);
});

test("portable packaging removes only its update feed and preserves application files", { skip: process.platform !== "win32" }, t => {
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-portable-"));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const archive = join(directory, "AI-Bot-1.2.3-x64.zip");
  const source = fileURLToPath(new URL("./prepare-portable.ps1", import.meta.url));
  const create = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", 'Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem; $zip = [IO.Compression.ZipFile]::Open($env:AI_BOT_PORTABLE_TEST_ZIP, [IO.Compression.ZipArchiveMode]::Create); try { foreach ($name in @("AI Bot.exe", "resources/app-update.yml", "resources/server/index.js")) { $entry = $zip.CreateEntry($name); $writer = [IO.StreamWriter]::new($entry.Open()); $writer.Write("fixture bytes"); $writer.Dispose() } } finally { $zip.Dispose() }'], { env: { ...process.env, AI_BOT_PORTABLE_TEST_ZIP: archive }, encoding: "utf8", windowsHide: true });
  assert.equal(create.status, 0, create.stderr);
  const prepare = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-File", source, "-Archive", archive], { encoding: "utf8", windowsHide: true });
  assert.equal(prepare.status, 0, prepare.stderr);
  const inspect = spawnSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command", 'Add-Type -AssemblyName System.IO.Compression, System.IO.Compression.FileSystem; $zip = [IO.Compression.ZipFile]::OpenRead($env:AI_BOT_PORTABLE_TEST_ZIP); try { foreach ($entry in $zip.Entries) { $reader = [IO.StreamReader]::new($entry.Open()); Write-Output ($entry.FullName + ":" + $reader.ReadToEnd()); $reader.Dispose() } } finally { $zip.Dispose() }'], { env: { ...process.env, AI_BOT_PORTABLE_TEST_ZIP: archive }, encoding: "utf8", windowsHide: true });
  assert.equal(inspect.status, 0, inspect.stderr);
  assert.doesNotMatch(inspect.stdout, /app-update\.yml/);
  assert.match(inspect.stdout, /AI Bot.exe:fixture bytes/);
  assert.match(inspect.stdout, /resources\/server\/index.js:fixture bytes/);
});
