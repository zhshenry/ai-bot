import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { latestPublishedRc, prepareStableRelease, verifyStableSource } from "./promote-release.mjs";
import { releaseFiles } from "./release-assets.mjs";

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "ai-bot-rc-source-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const git = (args, cwd = root) => execFileSync("git", ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", ...args], { cwd, encoding: "utf8", stdio: "pipe" }).trim();
  git(["init", "-b", "main"]);
  mkdirSync(join(root, "announcements"));
  writeFileSync(join(root, "announcements/releases.json"), JSON.stringify({updatedAt: "2026-12-03T00:00:00Z", releases: [{version: "0.3.0-rc.2", sections: ["RC behavior."]}]}));
  mkdirSync(join(root, "server")); mkdirSync(join(root, "src"));
  writeFileSync(join(root, ".gitignore"), "release/\n.aibot-scratch/\n");
  writeFileSync(join(root, "package.json"), JSON.stringify({ name: "ai-bot", version: "0.3.0-rc.2", dependencies: { fixture: "1.0.0" } }, null, 2));
  writeFileSync(join(root, "server/data-format-released.json"), JSON.stringify({ version: "0.3.0-rc.2", writes: 2, reads: 2 }, null, 2));
  writeFileSync(join(root, "CHANGELOG.md"), "# Changes\n\n## [0.3.0-rc.2] - 2026-12-03\n\n- RC behavior.\n\n## [0.2.1] - 2026-12-02\n\n- Earlier release.\n");
  writeFileSync(join(root, "src/feature.txt"), "frozen RC product");
  git(["add", "."]); git(["commit", "-m", "RC fixture"]); git(["tag", "v0.3.0-rc.2"]);
  const sourceCandidate = git(["rev-parse", "HEAD"]);
  writeFileSync(join(root, "src/feature.txt"), "later main product");
  const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")); pkg.version = "0.4.0-rc.1";
  writeFileSync(join(root, "package.json"), JSON.stringify(pkg));
  git(["add", "."]); git(["commit", "-m", "later main fixture"]);
  const release = { id: 42, tag_name: "v0.3.0-rc.2", draft: false, prerelease: true, assets: releaseFiles("0.3.0-rc.2").map(name => ({ name, state: "uploaded", digest: "sha256:" + "a".repeat(64) })) };
  const releases = [release, { id: 2, tag_name: "v0.2.1", draft: false, prerelease: false }, { id: 43, tag_name: "v0.4.0-rc.1", draft: true, prerelease: true }];
  const calls = [];
  const state = { cwd: root, remoteSha: sourceCandidate };
  const run = (command, args) => {
    calls.push({ command, args });
    if (command === "fixture-gh") return JSON.stringify(args.includes("--paginate") ? [releases] : release);
    assert.equal(command, "git");
    if (args[0] === "remote") return "https://github.com/zhshenry/ai-bot.git";
    if (args[0] === "ls-remote") return state.remoteSha + "\trefs/tags/" + release.tag_name;
    if (args[0] === "fetch") return "";
    return git(args, state.cwd);
  };
  const options = { root, run, gh: "fixture-gh", repo: "zhshenry/ai-bot", now: new Date("2026-12-04T00:00:00Z") };
  return { root, git, sourceCandidate, release, releases, calls, state, options };
}

test("latest RC selection is semantic and excludes drafts, stable releases and unrelated suffixes", () => {
  const item = (tag_name, extra = {}) => ({ tag_name, draft: false, prerelease: true, ...extra });
  assert.equal(latestPublishedRc([item("v0.3.0-rc.2"), item("v0.3.0-rc.10"), item("v0.4.0-rc.1", { draft: true }), item("v0.5.0-beta.1"), item("v0.3.0", { prerelease: false })]).tag_name, "v0.3.0-rc.10");
  assert.throws(() => latestPublishedRc([item("v0.3.0", { prerelease: false })]), /No published RC/);
});

test("formal preparation creates a real worktree from the published RC instead of later main", t => {
  const h = fixture(t), prepared = prepareStableRelease(h.options);
  assert.equal(prepared.sourceCandidate, h.sourceCandidate);
  assert.equal(prepared.sourceTag, "v0.3.0-rc.2");
  assert.equal(prepared.version, "0.3.0");
  assert.equal(prepared.requiresBuild, true);
  assert.equal(readFileSync(join(prepared.directory, "src/feature.txt"), "utf8"), "frozen RC product");
  assert.equal(JSON.parse(readFileSync(join(h.root, "package.json"), "utf8")).version, "0.4.0-rc.1");
  assert.equal(JSON.parse(readFileSync(join(prepared.directory, "package.json"), "utf8")).version, "0.3.0");
  assert.match(readFileSync(join(prepared.directory, "CHANGELOG.md"), "utf8"), /## \[0\.3\.0\] - 2026-12-04/);
  assert.equal(h.calls.some(call => call.args.includes("PATCH") || call.args.includes("upload")), false);
  assert.throws(() => prepareStableRelease(h.options), /already exists/);
});

test("formal source verification permits version changes and rejects changed product, dependencies or notes", t => {
  const h = fixture(t), prepared = prepareStableRelease(h.options);
  h.state.cwd = prepared.directory;
  h.git(["add", "package.json", "CHANGELOG.md", "server/data-format-released.json", "announcements/releases.json"], prepared.directory);
  h.git(["commit", "-m", "formal fixture version"], prepared.directory);
  const source = JSON.parse(readFileSync(join(prepared.directory, "release/metadata/source-rc.json"), "utf8"));
  const options = { ...h.options, root: prepared.directory, version: "0.3.0", source };
  verifyStableSource(options);
  h.releases.push({ ...h.release, id: 44, tag_name: "v0.3.0-rc.3" });
  assert.throws(() => verifyStableSource(options), /newer RC/);
  h.releases.pop();
  for (const [file, replace] of [
    ["package.json", text => text.replace('"fixture": "1.0.0"', '"fixture": "2.0.0"')],
    ["server/data-format-released.json", text => text.replace('"writes": 2', '"writes": 3')],
    ["announcements/releases.json", text => text.replace("RC behavior.", "Unreviewed behavior.")],
    ["CHANGELOG.md", text => text.replace("RC behavior.", "Unreviewed behavior.")],
  ]) {
    const target = join(prepared.directory, file), original = readFileSync(target, "utf8");
    writeFileSync(target, replace(original));
    assert.throws(() => verifyStableSource(options), /Only the version|changelog content/);
    writeFileSync(target, original);
  }
  h.state.remoteSha = "b".repeat(40);
  assert.throws(() => verifyStableSource(options), /source RC tag changed/);
  h.state.remoteSha = h.sourceCandidate;
  writeFileSync(join(prepared.directory, "src/feature.txt"), "unreviewed product");
  h.git(["add", "src/feature.txt"], prepared.directory); h.git(["commit", "-m", "bad product fixture"], prepared.directory);
  assert.throws(() => verifyStableSource(options), /product changes/);
});

test("preparation fails on incomplete latest RC assets or a moved source tag instead of falling back", t => {
  const h = fixture(t);
  h.release.assets.pop();
  assert.throws(() => prepareStableRelease(h.options), /complete original assets/);
  h.release.assets = releaseFiles("0.3.0-rc.2").map(name => ({ name, state: "uploaded", digest: "sha256:" + "a".repeat(64) }));
  h.state.remoteSha = "b".repeat(40);
  assert.throws(() => prepareStableRelease(h.options), /tag moved/);
  assert.equal(h.calls.some(call => call.args.includes("worktree")), false);
});
