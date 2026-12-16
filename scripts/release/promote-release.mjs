import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { releaseFiles, requireCheck } from "./release-assets.mjs";
import { compareReleaseVersions, releaseTag, releaseVersion } from "./release-version.mjs";

export const PRERELEASE_NOTICE = "本版为 RC 预发布版。已开启「接收预发布更新」的安装版可接收，也可手动下载；不替换正式最新版。";
const read = file => readFileSync(file, "utf8").replace(/^\uFEFF/, "");
const json = file => JSON.parse(read(file));
const header = version => new RegExp(`^## \\[${version.replaceAll(".", "\\.")}\\][^\\r\\n]*`, "m");
const historyFile = "announcements/releases.json";
function promotedHistory(run, sourceCandidate, rc) {
  const history = JSON.parse(run("git", ["show", sourceCandidate + ":" + historyFile]));
  if (history.releases[0]?.version !== rc.version) {
    requireCheck(!run("git", ["ls-tree", sourceCandidate, "--", "docs/operations/release-notes.json"]), "Expected the frozen RC history.");
    return history;
  }
  history.releases[0].version = rc.base;
  history.updatedAt = new Date(Date.parse(history.updatedAt) + 1000).toISOString();
  return history;
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

function remoteTag(run, tag) {
  const refs = run("git", ["ls-remote", "--tags", "origin", `refs/tags/${tag}`, `refs/tags/${tag}^{}`]).split(/\r?\n/);
  const ref = refs.find(line => line.endsWith(`refs/tags/${tag}^{}`)) ?? refs.find(line => line.endsWith(`refs/tags/${tag}`));
  const sha = ref?.split("\t")[0];
  requireCheck(/^[0-9a-f]{40}$/.test(sha ?? ""), "The published RC tag must resolve to an exact commit.");
  return sha;
}

export function latestPublishedRc(releases) {
  const candidates = releases.filter(release => {
    try { return release.draft === false && release.prerelease === true && releaseTag(release.tag_name).prerelease; }
    catch { return false; }
  });
  candidates.sort((a, b) => compareReleaseVersions(releaseTag(b.tag_name).version, releaseTag(a.tag_name).version));
  requireCheck(candidates.length > 0, "No published RC is available to prepare as a stable release.");
  return candidates[0];
}

export function prepareStableRelease({ run, gh, repo, root, now = new Date() }) {
  const origin = run("git", ["remote", "get-url", "origin"]);
  requireCheck(origin.replace(/\.git$/, "") === `https://github.com/${repo}` || origin === `git@github.com:${repo}.git`, "Unexpected release repository.");
  const releases = JSON.parse(run(gh, ["api", "--paginate", "--slurp", `repos/${repo}/releases?per_page=100`])).flat();
  const release = latestPublishedRc(releases), parsed = releaseTag(release.tag_name), sourceCandidate = remoteTag(run, release.tag_name);
  for (const value of releases.filter(value => value.draft === false && value.prerelease === false)) requireCheck(compareReleaseVersions(parsed.base, releaseTag(value.tag_name).base) > 0, "The latest RC must advance every published formal release.");
  const names = releaseFiles(parsed.version);
  requireCheck(release.assets?.length === names.length && names.every(name => release.assets.some(asset => asset.name === name && asset.state === "uploaded" && /^sha256:[0-9a-f]{64}$/.test(asset.digest))), "The latest published RC must contain its complete original assets.");
  run("git", ["fetch", "origin", `refs/tags/${release.tag_name}:refs/tags/${release.tag_name}`]);
  requireCheck(run("git", ["rev-parse", `${release.tag_name}^{commit}`]) === sourceCandidate, "The source RC tag moved during preparation.");
  const pkg = JSON.parse(run("git", ["show", `${sourceCandidate}:package.json`]));
  const format = JSON.parse(run("git", ["show", `${sourceCandidate}:server/data-format-released.json`]));
  const changelog = run("git", ["show", `${sourceCandidate}:CHANGELOG.md`]);
  requireCheck(pkg.version === parsed.version && format.version === parsed.version && header(parsed.version).test(changelog), "RC source version, data-format record and changelog must agree.");
  const history = promotedHistory(run, sourceCandidate, parsed);
  const branch = `codex/stable-${parsed.base}-from-rc-${parsed.rc}`;
  const directory = path.join(root, ".aibot-scratch/worktrees", `stable-${parsed.base}-from-rc-${parsed.rc}`);
  requireCheck(!existsSync(directory), `Stable preparation already exists; inspect and continue it: ${directory}`);
  mkdirSync(path.dirname(directory), { recursive: true });
  run("git", ["worktree", "add", "-b", branch, directory, sourceCandidate]);
  const date = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
  writeFileSync(path.join(directory, "package.json"), JSON.stringify({ ...pkg, version: parsed.base }, null, 2) + "\n");
  writeFileSync(path.join(directory, "server/data-format-released.json"), JSON.stringify({ ...format, version: parsed.base }, null, 2) + "\n");
  writeFileSync(path.join(directory, "CHANGELOG.md"), changelog.replace(header(parsed.version), `## [${parsed.base}] - ${date}`) + "\n");
  if (history.releases[0]?.version === parsed.base) writeFileSync(path.join(directory, historyFile), JSON.stringify(history, null, 2) + "\n");
  const source = { version: parsed.base, sourceTag: release.tag_name, sourceCandidate, sourceReleaseId: release.id, preparedAt: now.toISOString() };
  mkdirSync(path.join(directory, "release/metadata"), { recursive: true });
  writeFileSync(path.join(directory, "release/metadata/source-rc.json"), JSON.stringify(source, null, 2) + "\n");
  return { ...source, directory, branch, requiresBuild: true };
}

export function verifyStableSource({ run, gh, repo, root, version, source }) {
  const parsed = releaseVersion(version), rc = releaseTag(source?.sourceTag);
  requireCheck(!parsed.prerelease && rc.prerelease && parsed.base === rc.base && source.version === version && /^[0-9a-f]{40}$/.test(source.sourceCandidate ?? "") && Number.isSafeInteger(source.sourceReleaseId), "A formal release requires its frozen RC source record.");
  requireCheck(remoteTag(run, source.sourceTag) === source.sourceCandidate, "The frozen source RC tag changed.");
  const releases = JSON.parse(run(gh, ["api", "--paginate", "--slurp", `repos/${repo}/releases?per_page=100`])).flat();
  const latest = latestPublishedRc(releases);
  requireCheck(latest.id === source.sourceReleaseId && latest.tag_name === source.sourceTag, "A newer RC is available; prepare that source before formal publication.");
  for (const value of releases.filter(value => value.draft === false && value.prerelease === false)) requireCheck(compareReleaseVersions(version, releaseTag(value.tag_name).base) > 0, "Formal publication must advance the current stable release.");
  const published = JSON.parse(run(gh, ["api", `repos/${repo}/releases/${source.sourceReleaseId}`]));
  requireCheck(published.tag_name === source.sourceTag && published.draft === false && published.prerelease === true, "The source RC must still be a published prerelease.");
  const changed = run("git", ["diff", "--name-only", source.sourceCandidate, "HEAD"]).split(/\r?\n/).filter(Boolean);
  requireCheck(changed.every(file => ["package.json", "CHANGELOG.md", "server/data-format-released.json", historyFile].includes(file)), "Formal preparation must not include product changes after the source RC.");
  for (const file of ["package.json", "server/data-format-released.json"]) {
    const original = JSON.parse(run("git", ["show", `${source.sourceCandidate}:${file}`])), current = json(path.join(root, file));
    requireCheck(original.version === rc.version && current.version === version && same({ ...current, version: rc.version }, original), `Only the version may change in ${file}.`);
  }
  requireCheck(same(promotedHistory(run, source.sourceCandidate, rc), json(path.join(root, historyFile))), "Only the version may change in release history.");
  const original = run("git", ["show", `${source.sourceCandidate}:CHANGELOG.md`]), current = read(path.join(root, "CHANGELOG.md"));
  const oldHeading = header(rc.version).exec(original)?.[0];
  requireCheck(oldHeading && header(version).test(current) && current.replace(header(version), oldHeading).trim() === original.trim(), "Formal changelog content must come from the source RC.");
}
