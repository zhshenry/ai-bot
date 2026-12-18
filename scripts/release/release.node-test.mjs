import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { reviewNotes } from "./notes.mjs";
import { releaseFiles, inspectReleaseFiles, downloadRelease } from "./release-assets.mjs";
const hash = (value, algorithm = "sha256", format = "hex") => createHash(algorithm).update(value).digest(format);
function fixture(t, version = "1.2.3") {
  const directory = mkdtempSync(join(tmpdir(), "ai-bot-release-")), installer = Buffer.from("synthetic installer");
  const files = releaseFiles(version);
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

test("RC installers verify their own versioned GitHub metadata", async t => {
  const { directory, version, files } = fixture(t, "1.2.3-rc.2");
  assert.deepEqual(files, ["AI-Bot-1.2.3-rc.2-setup.exe", "AI-Bot-1.2.3-rc.2-setup.exe.blockmap", "latest.yml", "SHA256SUMS.txt"]);
  assert.equal((await inspectReleaseFiles(directory, version)).length, 4);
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

test("the publisher CLI defaults to RC and rejects an unrequested formal publication", async t => {
  for (const version of ["1.2.3-rc.2", "1.2.3"]) {
    const { directory, files } = fixture(t, version), project = join(directory, "project"), tooling = join(project, "scripts/release"), release = join(project, "release");
    mkdirSync(tooling, { recursive: true }); mkdirSync(release, { recursive: true }); mkdirSync(join(project, "node_modules"));
    for (const file of files) copyFileSync(join(directory, file), join(release, file));
    for (const file of ["publish.mjs", "release-assets.mjs", "release-version.mjs", "promote-release.mjs", "release-progress.mjs", "actions-verification.mjs", "actions-artifact.mjs", "runner-io.mjs"]) copyFileSync(fileURLToPath(new URL("./" + file, import.meta.url)), join(tooling, file));
    for (const file of ["electron-builder.yml", "electron-builder.release.yml"]) copyFileSync(fileURLToPath(new URL("../../" + file, import.meta.url)), join(project, file));
    cpSync(dirname(createRequire(import.meta.url).resolve("yaml/package.json")), join(project, "node_modules/yaml"), { recursive: true });
    writeFileSync(join(project, "package.json"), JSON.stringify({ name: "ai-bot", version }));
    writeFileSync(join(project, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
    if (version.includes("-rc.")) {
      const git = (...args) => execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "-c", "commit.gpgsign=false", ...args], {cwd: project, stdio: "pipe"});
      writeFileSync(join(tooling, "notes.mjs"), "export * from " + JSON.stringify(new URL("./notes.mjs", import.meta.url).href));
      mkdirSync(join(project, "announcements"));
      mkdirSync(join(project, "docs/operations"), {recursive: true});
      writeFileSync(join(project, "announcements/releases.json"), JSON.stringify({version: 1, updatedAt: "2026-11-01T00:00:00Z", releases: []}));
      writeFileSync(join(project, "CHANGELOG.md"), "## [1.2.2]\n\n- Previous release.\n");
      git("init", "--quiet"); git("add", "announcements", "CHANGELOG.md"); git("commit", "-m", "source"); git("tag", "v1.2.2"); git("tag", "v1.2.3-rc.1");
      const data = await reviewNotes(project, {version, date: "2026-12-04", previous: ["Previous changes."],
        handoffs: [{files: [], releaseNotes: {items: [{category: "新增功能", text: "Current candidate."}]}}]});
      writeFileSync(join(project, "docs/operations/release-notes.json"), JSON.stringify({...data.review, reviewed: data.digest}));
      writeFileSync(join(project, "announcements/releases.json"), data.feed);
      writeFileSync(join(project, "CHANGELOG.md"), data.changelog);
    }
    const result = spawnSync(process.execPath, [join(tooling, "publish.mjs"), "--dry-run"], { encoding: "utf8", env: { ...process.env, AI_BOT_RELEASE_TAG: "v" + version } });
    if (version.includes("-rc.")) {
      assert.equal(result.status, 0, result.stderr);
      assert.match(result.stdout, /--prerelease/);
      assert.match(result.stdout, /AI-Bot-1\.2\.3-rc\.2-setup\.exe/);
      assert.ok(result.stdout.indexOf('- Current candidate.') < result.stdout.indexOf('安装版（Setup）'));
      assert.match(result.stdout, /## 安装与数据/);
      writeFileSync(join(project, "CHANGELOG.md"), "## [" + version + "]\n\n- Not reviewed.\n");
      const changed = spawnSync(process.execPath, [join(tooling, "publish.mjs"), "--dry-run"], {encoding: "utf8"});
      assert.notEqual(changed.status, 0);
      assert.match(changed.stderr, /Reviewed release notes/);
    } else {
      assert.notEqual(result.status, 0);
      assert.match(result.stderr, /default to RC/);
    }
  }
});

test("preparing an installer-only release generates three checksums without a ZIP", async t => {
  const { directory, files, version } = fixture(t);
  const project = join(directory, "project"), release = join(project, "release"), tooling = join(project, "scripts/release");
  mkdirSync(release, { recursive: true }); mkdirSync(tooling, { recursive: true });
  writeFileSync(join(project, "package.json"), JSON.stringify({ version }));
  for (const file of files.slice(0, -1)) copyFileSync(join(directory, file), join(release, file));
  for (const file of ["prepare-release.mjs", "release-assets.mjs", "release-version.mjs"]) copyFileSync(fileURLToPath(new URL("./" + file, import.meta.url)), join(tooling, file));
  mkdirSync(join(release, "metadata"));
  writeFileSync(join(release, "metadata/stage.sha256"), "wrong installer");
  assert.notEqual(spawnSync(process.execPath, [join(tooling, "prepare-release.mjs")]).status, 0);
  writeFileSync(join(release, "metadata/stage.sha256"), hash(readFileSync(join(release, files[0]))));
  const prepare = spawnSync(process.execPath, [join(tooling, "prepare-release.mjs")], { encoding: "utf8" });
  assert.equal(prepare.status, 0, prepare.stderr);
  assert.match(readFileSync(join(release, "latest.yml"), "utf8"), /^aiBotStage: 1$/m);
  assert.equal(readFileSync(join(release, "SHA256SUMS.txt"), "utf8").trim().split("\n").length, 3);
  assert.deepEqual(JSON.parse(readFileSync(join(release, "metadata/assets.json"), "utf8")).map(asset => asset.name), files);
  assert.equal((await inspectReleaseFiles(release, version)).length, 4);
});
