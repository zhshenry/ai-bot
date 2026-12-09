import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { selectPushScope } from "../ci-scope.mjs";
import { cancelRedundantCi, waitForDocumentationCi, waitForPreviousCi } from "./close-ci.mjs";
import { hashBytes, prepareCloseEvidence } from "./close-evidence.mjs";
import { requireCheck } from "./release-assets.mjs";
import { releaseTag } from "./release-version.mjs";
import { openProgress, releaseStage } from "./release-progress.mjs";
import { command } from "./runner-io.mjs";

export function gitAt(root) {
  return (args, binary = false) => {
    const result = spawnSync("git", args, { cwd: root, encoding: binary ? null : "utf8", windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    requireCheck(result.status === 0, result.error?.message ?? result.stderr?.toString() ?? "Git failed.");
    return binary || args.includes("-z") ? result.stdout : result.stdout.trim();
  };
}

export function pendingDocs(root, git) {
  const files = [...new Set([
    ...git(["diff", "--name-only", "--no-renames", "-z"] ).split("\0"),
    ...git(["diff", "--cached", "--name-only", "--no-renames", "-z"]).split("\0"),
    ...git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0"),
  ].filter(Boolean))].sort();
  requireCheck(!files.length || !selectPushScope(files).runtime, "Release closing only accepts documentation; preserve source changes separately.");
  return files.map(file => {
    const path = join(root, file);
    requireCheck(!existsSync(path) || lstatSync(path).isFile(), `Closing requires a regular file: ${file}`);
    return { file, sha256: existsSync(path) ? hashBytes(readFileSync(path)) : null,
      object: existsSync(path) ? git(["hash-object", `--path=${file}`, "--", file]) : null };
  });
}

export function verifyStagedDocs(root, git, snapshot) {
  const staged = git(["diff", "--cached", "--name-only", "--no-renames", "-z"]).split("\0").filter(Boolean).sort();
  requireCheck(JSON.stringify(staged) === JSON.stringify(snapshot.map(item => item.file)), "Staged file list changed during closing.");
  for (const { file, sha256, object } of snapshot) {
    if (sha256 === null) { requireCheck(!existsSync(join(root, file)) && !git(["ls-files", "--stage", "--", file]), `Deletion was not staged: ${file}`); continue; }
    requireCheck(git(["rev-parse", `:${file}`]) === object && hashBytes(readFileSync(join(root, file))) === sha256,
      `Staged bytes differ from the prepared file: ${file}`);
    if (/\/evidence\/release-v[^/]+\//.test(file)) requireCheck(hashBytes(git(["show", `:${file}`], true)) === sha256, `Original evidence bytes changed in the index: ${file}`);
  }
}

export async function submitClose({ root, git, record, read, remote = "origin", sleep, onWait, measure = (_name, action) => action() }) {
  requireCheck(git(["branch", "--show-current"]) === "dev", "Close from the root development branch dev.");
  const head = git(["rev-parse", "HEAD"]), remotes = {};
  for (const branch of ["dev", "main"]) {
    const sha = (await measure(`close:remote:${branch}`, () => git(["ls-remote", remote, `refs/heads/${branch}`]))).split(/\s/)[0];
    requireCheck(/^[a-f0-9]{40}$/.test(sha), `Missing remote ${branch}.`);
    git(["merge-base", "--is-ancestor", sha, head]);
    const files = git(["diff", "--name-only", "--no-renames", "-z", `${sha}..${head}`]).split("\0").filter(Boolean);
    requireCheck(!files.length || !selectPushScope(files).runtime, `Remote ${branch} has unclosed source differences; integrate the release first.`);
    remotes[branch] = sha;
  }
  git(["merge-base", "--is-ancestor", record.candidate, head]);
  const snapshot = await measure("close:document-snapshot", () => pendingDocs(root, git));
  for (const sha of new Set(Object.values(remotes))) await measure(`close:predecessor-ci:${sha}`, () => waitForPreviousCi({ sha, read, sleep, onWait }));
  requireCheck(git(["rev-parse", "HEAD"]) === head && JSON.stringify(pendingDocs(root, git)) === JSON.stringify(snapshot), "Working files changed while waiting for CI; review them before retrying.");
  await measure("close:commit", () => {
    if (snapshot.length) {
      git(["add", "-A", "--", ...snapshot.map(item => item.file)]);
      verifyStagedDocs(root, git, snapshot);
      git(["commit", "-m", `docs: close ${record.tag} release evidence`]);
      requireCheck(git(["rev-parse", "HEAD^"]) === head, "Commit parent changed during closing.");
      requireCheck(JSON.stringify(git(["diff", "--name-only", "--no-renames", "-z", "HEAD^..HEAD"]).split("\0").filter(Boolean).sort()) === JSON.stringify(snapshot.map(item => item.file)), "Commit scope changed during closing.");
      for (const { file, object } of snapshot) if (object !== null) requireCheck(git(["rev-parse", `HEAD:${file}`]) === object, `Committed evidence changed: ${file}`);
    }
  });
  for (const [branch, sha] of Object.entries(remotes)) requireCheck(git(["ls-remote", remote, `refs/heads/${branch}`]).split(/\s/)[0] === sha, "Remote changed while waiting; retry closing from its actual predecessor.");
  const commit = git(["rev-parse", "HEAD"]);
  await measure("close:push", () => git(["push", "--atomic", remote, "HEAD:refs/heads/dev", "HEAD:refs/heads/main"]));
  return { commit, predecessors: remotes, files: snapshot.map(item => item.file) };
}

async function main() {
  const { values } = parseArgs({ options: { tag: { type: "string" }, progress: { type: "string" }, "from-version": { type: "string", multiple: true },
    submit: { type: "boolean" }, "cancel-run": { type: "string" }, "keep-run": { type: "string" } } });
  const root = resolve(import.meta.dirname, "../.."), repo = "zhshenry/ai-bot", git = gitAt(root);
  const api = async endpoint => JSON.parse(await command(root, ["gh", "api", endpoint]));
  const read = endpoint => api(`repos/${repo}${endpoint}`);
  if (values["cancel-run"] || values["keep-run"]) {
    requireCheck(!values.submit && !values.progress && !values.tag && !values["from-version"], "Cancellation is a separate guarded operation.");
    await cancelRedundantCi({ runId: values["cancel-run"], keepId: values["keep-run"], repo, read,
      cancel: id => {
        const result = spawnSync(process.platform === "win32" ? "gh.exe" : "gh", ["api", "--method", "POST", `repos/${repo}/actions/runs/${id}/cancel`], { encoding: "utf8", windowsHide: true });
        requireCheck(result.status === 0, result.stderr || "CI cancellation failed.");
      } });
    console.log("Cancelled only the duplicate covered by a successful run of the same commit."); return;
  }
  const tag = values.tag ?? "v" + JSON.parse(readFileSync(join(root, "package.json"), "utf8")).version;
  releaseTag(tag);
  requireCheck(git(["branch", "--show-current"]) === "dev", "Prepare release closing on dev.");
  const progress = JSON.parse(readFileSync(resolve(root, values.progress ?? `.aibot-scratch/verify-evidence/release-progress/${tag}/progress.json`), "utf8"));
  requireCheck(progress.tag === tag, "Requested tag differs from the release progress.");
  const timing = openProgress(join(root, ".aibot-scratch/verify-evidence/release-progress", tag, "close-timing/progress.json"), progress);
  const measure = (name, action) => releaseStage(timing, name, action);
  const record = await measure("close:evidence", () => prepareCloseEvidence({ root, progress, fromVersions: values["from-version"], read: api, measure }));
  console.log(`Prepared byte-preserved evidence: ${record.directory}. Finish requirement, task and register documents before --submit.`);
  if (!values.submit) return;
  requireCheck(/^(?:https:\/\/github\.com\/|git@github\.com:)zhshenry\/ai-bot(?:\.git)?$/.test(git(["remote", "get-url", "--push", "origin"])) &&
    process.env.AI_BOT_RELEASE_APPROVED_SHA === record.candidate, "Submitting requires the product origin and already authorized exact release candidate.");
  await measure("close:fetch", () => git(["fetch", "origin", "dev", "main"]));
  const result = await submitClose({ root, git, record, read, measure });
  const state = join(root, ".aibot-scratch/verify-evidence/release-progress", tag, "close.json");
  const save = ci => { mkdirSync(dirname(state), { recursive: true }); writeFileSync(state, JSON.stringify({ ...result, evidence: record.directory, ci }, null, 2) + "\n"); };
  save({ status: "waiting" });
  const ci = await measure("close:documentation-ci", () => waitForDocumentationCi({ sha: result.commit, read })); save({ status: "passed", ...ci });
  console.log(`One documentation commit and its documentation-only CI passed: ${result.commit}.`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main().catch(error => { console.error(error.message); process.exitCode = 1; });
