import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { releaseFiles, inspectReleaseFiles, downloadRelease } from "./release-assets.mjs";
const hash = (value, algorithm = "sha256", format = "hex") => createHash(algorithm).update(value).digest(format);
function fixture(t) {
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-release-")), version = "1.2.3", installer = Buffer.from("synthetic installer");
  const files = [`AI-Bot-${version}-setup.exe`, `AI-Bot-${version}-setup.exe.blockmap`, "latest.yml", "SHA256SUMS.txt"];
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  writeFileSync(join(directory, files[0]), installer); writeFileSync(join(directory, files[1]), "blockmap");
  const sha512 = hash(installer, "sha512", "base64");
  writeFileSync(join(directory, files[2]), `version: ${version}\nfiles:\n  - url: ${files[0]}\n    sha512: ${sha512}\n    size: ${installer.length}\npath: ${files[0]}\nsha512: ${sha512}\n`);
  writeFileSync(join(directory, files.at(-1)), files.slice(0, -1).map(file => `${hash(readFileSync(join(directory, file)))} *${file}`).join("\n") + "\n");
  return { directory, files, version };
}
test("installer-only releases check all four original assets", async t => {
  const { directory, files, version } = fixture(t);
  assert.deepEqual(releaseFiles(version), files);
  assert.equal((await inspectReleaseFiles(directory, version)).length, 4);
  writeFileSync(join(directory, files[1]), "corrupted blockmap");
  await assert.rejects(inspectReleaseFiles(directory, version), /SHA256SUMS/);
});
test("update metadata cannot name another version or installer even when checksums were recomputed", async t => {
  const { directory, files, version } = fixture(t);
  writeFileSync(join(directory, files[2]), readFileSync(join(directory, files[2]), "utf8").replace("version: 1.2.3", "version: 9.9.9"));
  await assert.rejects(inspectReleaseFiles(directory, version), /version|版本/);
});
test("wrong release tags and unexpected ZIP assets are rejected before any download", async t => {
  const { directory, files, version } = fixture(t); let called = false;
  await assert.rejects(downloadRelease({ directory, tag: "v" + version, release: { tag_name: "v9.9.9", draft: true }, draft: true, run: () => { called = true; } }));
  assert.equal(called, false);
  await assert.rejects(downloadRelease({ directory, tag: "v" + version, release: { tag_name: "v" + version, draft: true, assets: [...files, `AI-Bot-${version}-x64.zip`].map(name => ({ name })) }, draft: true, run: () => { called = true; } }), /expected assets/);
  assert.equal(called, false);
});
test("four-asset public downloads verify the accepted bytes and update metadata", async t => {
  const { directory, files, version } = fixture(t), repo = "zhshenry/ai-bot", tag = "v" + version;
  const accepted = await inspectReleaseFiles(directory, version), downloaded = [];
  const release = { id: 42, tag_name: tag, draft: false, assets: accepted.map(asset => ({ name: asset.name, size: asset.size, state: "uploaded", digest: "sha256:" + asset.sha256, browser_download_url: `https://github.com/${repo}/releases/download/${tag}/${asset.name}` })) };
  const report = await downloadRelease({ directory: join(directory, "downloads"), repo, tag, release, expected: accepted, curl: "fixture-curl", run: (command, args) => {
    assert.equal(command, "fixture-curl");
    const name = args.at(-1).split("/").at(-1);
    copyFileSync(join(directory, name), args[args.indexOf("--output") + 1]);
    downloaded.push(name);
  } });
  assert.equal(report.status, "passed");
  assert.deepEqual(downloaded, files);
  assert.deepEqual(report.assets.map(asset => asset.sha256), accepted.map(asset => asset.sha256));
  assert.ok(report.assets.every(asset => asset.downloaded));
  assert.equal(report.updateMetadata.checksumsVerified, true);
});

test("publisher refuses an implicit stage before touching GitHub", () => {
  const result = spawnSync(process.execPath, [fileURLToPath(new URL("./publish.mjs", import.meta.url))], { encoding: "utf8" });
  assert.notEqual(result.status, 0); assert.match(result.stderr, /explicit stage/);
});

test("preparing an installer-only release generates three checksums without a ZIP", async t => {
  const { directory, files, version } = fixture(t);
  const project = join(directory, "project"), release = join(project, "release"), tooling = join(project, "scripts/release");
  mkdirSync(release, { recursive: true }); mkdirSync(tooling, { recursive: true });
  writeFileSync(join(project, "package.json"), JSON.stringify({ version }));
  for (const file of files.slice(0, -1)) copyFileSync(join(directory, file), join(release, file));
  for (const file of ["prepare-release.mjs", "release-assets.mjs"]) copyFileSync(fileURLToPath(new URL("./" + file, import.meta.url)), join(tooling, file));
  const prepare = spawnSync(process.execPath, [join(tooling, "prepare-release.mjs")], { encoding: "utf8" });
  assert.equal(prepare.status, 0, prepare.stderr);
  assert.equal(readFileSync(join(release, "SHA256SUMS.txt"), "utf8").trim().split("\n").length, 3);
  assert.deepEqual(JSON.parse(readFileSync(join(release, "metadata/assets.json"), "utf8")).map(asset => asset.name), files);
  assert.equal((await inspectReleaseFiles(release, version)).length, 4);
});
