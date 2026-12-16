import { spawnSync } from "node:child_process";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { selectPushScope } from "../ci-scope.mjs";
import { cancelRedundantCi, retryTransient, waitForDocumentationCi, waitForPreviousCi } from "./close-ci.mjs";
import { EVIDENCE, hashBytes, prepareCloseEvidence } from "./close-evidence.mjs";
import { requireCheck } from "./release-assets.mjs";
import { releaseTag } from "./release-version.mjs";
import { openProgress, releaseStage } from "./release-progress.mjs";
import { command, inside, readJson, writeJson } from "./runner-io.mjs";

export function gitAt(root) {
  return (args, binary = false, input) => {
    const result = spawnSync("git", args, { cwd: root, input, encoding: binary ? null : "utf8", windowsHide: true, maxBuffer: 32 * 1024 * 1024 });
    requireCheck(result.status === 0, result.error?.message ?? result.stderr?.toString() ?? "Git failed.");
    return binary || args.includes("-z") ? result.stdout : result.stdout.trim();
  };
}

const conversion = ["-c", "core.autocrlf=input", "-c", "core.safecrlf=false"];

function objects(git, files, raw = false) {
  if (!files.length) return [];
  const ids = git([...conversion, "hash-object", ...(raw ? ["--no-filters"] : []), "--stdin-paths"], false, files.join("\n") + "\n").split("\n");
  requireCheck(ids.length === files.length && ids.every(id => /^[a-f0-9]{40}$/.test(id)), "Incomplete closing object list.");
  return ids;
}

function treeEntries(git, ref) {
  return new Map(git(ref ? ["ls-tree", "-r", "-z", ref] : ["ls-files", "--stage", "-z"])
    .split("\0").filter(Boolean).map(entry => {
      const index = entry.indexOf("\t"), fields = entry.slice(0, index).split(" ");
      return [entry.slice(index + 1), fields[ref ? 2 : 1]];
    }));
}

export function pendingDocs(root, git, scope) {
  const staged = git(["diff", "--cached", "--name-only", "--no-renames", "-z"]).split("\0").filter(Boolean);
  const files = [...new Set([
    ...git(["diff", "--name-only", "--no-renames", "-z"] ).split("\0"),
    ...staged,
    ...git(["ls-files", "--others", "--exclude-standard", "-z"]).split("\0"),
  ].filter(Boolean))].sort();
  requireCheck(!files.length || !selectPushScope(files).runtime, "Release closing only accepts documentation; preserve source changes separately.");
  if (scope) {
    requireCheck(!files.some(file => file.endsWith(".gitattributes") && !scope.has(file)), "Unreviewed Git attributes can change the staged bytes.");
    requireCheck(staged.every(file => scope.has(file)), "Preserve unrelated staged files before closing.");
    for (const [file, expected] of scope) if (!files.includes(file)) requireCheck(hashBytes(readFileSync(inside(root, file))) === expected, `Closing input changed: ${file}`);
  }
  const selected = scope ? files.filter(file => scope.has(file)) : files;
  const snapshot = selected.map(file => {
    const path = inside(root, file);
    requireCheck(!existsSync(path) || lstatSync(path).isFile(), `Closing requires a regular file: ${file}`);
    const sha256 = existsSync(path) ? hashBytes(readFileSync(path)) : null;
    if (scope) requireCheck(sha256 === scope.get(file), `Closing input changed: ${file}`);
    return { file, sha256, object: null };
  });
  const present = snapshot.filter(item => item.sha256 !== null);
  const ids = objects(git, present.map(item => item.file));
  present.forEach((item, i) => { item.object = ids[i]; });
  return snapshot;
}

export function verifyStagedDocs(root, git, snapshot) {
  const staged = git(["diff", "--cached", "--name-only", "--no-renames", "-z"]).split("\0").filter(Boolean).sort();
  requireCheck(JSON.stringify(staged) === JSON.stringify(snapshot.map(item => item.file)), "Staged file list changed during closing.");
  const index = treeEntries(git);
  const evidence = snapshot.filter(item => item.object && /\/evidence\/release-v[^/]+\//.test(item.file)).map(item => item.file);
  const raw = objects(git, evidence, true);
  evidence.forEach((file, i) => requireCheck(index.get(file) === raw[i], `Original evidence bytes changed in the index: ${file}`));
  for (const { file, sha256, object } of snapshot) {
    if (sha256 === null) { requireCheck(!existsSync(join(root, file)) && !git(["ls-files", "--stage", "--", file]), `Deletion was not staged: ${file}`); continue; }
    requireCheck(index.get(file) === object && hashBytes(readFileSync(join(root, file))) === sha256,
      `Staged bytes differ from the prepared file: ${file}`);
  }
}

export function closingFiles(root, record, documents) {
  if (!documents) return;
  requireCheck(Array.isArray(documents) && documents.length, "Missing reviewed documents.");
  const scope = new Map();
  for (const {path, sha256} of documents) {
    requireCheck(path.startsWith("docs/") && path.endsWith(".md") && !scope.has(path) && /^[a-f0-9]{64}$/.test(sha256), "Invalid reviewed closing document.");
    scope.set(path, sha256);
  }
  for (const file of record.files) scope.set(`${record.directory}/${file.file}`, file.sha256);
  for (const file of [`${record.directory}/manifest.json`, `${EVIDENCE}/.gitattributes`]) scope.set(file, hashBytes(readFileSync(inside(root, file))));
  return scope;
}

export async function submitClose({ root, git, record, read, remote = "origin", scope, state, sleep, onWait, measure = (_name, action) => action() }) {
  requireCheck(git(["branch", "--show-current"]) === "dev", "Close from the root development branch dev.");
  const head = git(["rev-parse", "HEAD"]), remotes = {};
  const remoteHead = branch => git(["ls-remote", remote, `refs/heads/${branch}`]).split(/\s/)[0];
  for (const branch of ["dev", "main"]) {
    const sha = await measure(`close:remote:${branch}`, () => retryTransient(() => remoteHead(branch), sleep));
    requireCheck(/^[a-f0-9]{40}$/.test(sha), `Missing remote ${branch}.`);
    git(["merge-base", "--is-ancestor", sha, head]);
    const files = git(["diff", "--name-only", "--no-renames", "-z", `${sha}..${head}`]).split("\0").filter(Boolean);
    requireCheck(!files.length || !selectPushScope(files).runtime, `Remote ${branch} has unclosed source differences; integrate the release first.`);
    remotes[branch] = sha;
  }
  git(["merge-base", "--is-ancestor", record.candidate, head]);
  const snapshot = await measure("close:document-snapshot", () => pendingDocs(root, git, scope));
  const attributes = `${EVIDENCE}/.gitattributes`;
  if (scope && snapshot.some(item => item.file === attributes)) {
    const previous = git(["ls-tree", head, "--", attributes]) ? git(["show", `${head}:${attributes}`]) : "";
    const rule = record.directory.slice(EVIDENCE.length + 1) + "/** -text";
    const current = readFileSync(join(root, attributes), "utf8").replaceAll("\r\n", "\n").trim();
    requireCheck(current === [previous.replaceAll("\r\n", "\n"), rule].filter(Boolean).join("\n"), "Unreviewed evidence attributes.");
  }
  const identity = { tag: record.tag, candidate: record.candidate, releaseId: record.releaseId, evidence: record.directory,
    scopeHash: hashBytes(JSON.stringify(scope ? [...scope] : null)) };
  const saved = state && existsSync(state) ? readJson(state) : null;
  if (saved) {
    requireCheck(Object.entries(identity).every(([key, value]) => saved[key] === value) && saved.commit === head && !snapshot.length,
      "Closing checkpoint differs from the approved release or local documents.");
    if (remotes.dev === head && remotes.main === head) return saved;
    requireCheck(saved.ci?.status === "prepared" && saved.predecessors.dev === remotes.dev && saved.predecessors.main === remotes.main,
      "Remote changed after closing checkpoint.");
  }
  for (const sha of new Set(Object.values(remotes))) await measure(`close:predecessor-ci:${sha}`, () => waitForPreviousCi({ sha, read, sleep, onWait }));
  requireCheck(git(["rev-parse", "HEAD"]) === head && JSON.stringify(pendingDocs(root, git, scope)) === JSON.stringify(snapshot), "Working files changed while waiting for CI; review them before retrying.");
  await measure("close:commit", () => {
    if (snapshot.length) {
      const stage = (mode, items) => git([...conversion, "--literal-pathspecs", "add", mode, "--pathspec-from-file=-", "--pathspec-file-nul"],
        false, items.map(item => item.file).join("\0") + "\0");
      stage("-A", snapshot);
      const present = snapshot.filter(item => item.object);
      if (present.length) stage("--renormalize", present);
      verifyStagedDocs(root, git, snapshot);
      git(["commit", "-m", `docs: close ${record.tag} release evidence`]);
      requireCheck(git(["rev-parse", "HEAD^"]) === head, "Commit parent changed during closing.");
      requireCheck(JSON.stringify(git(["diff", "--name-only", "--no-renames", "-z", "HEAD^..HEAD"]).split("\0").filter(Boolean).sort()) === JSON.stringify(snapshot.map(item => item.file)), "Commit scope changed during closing.");
      const committed = treeEntries(git, "HEAD");
      for (const { file, object } of snapshot) requireCheck((committed.get(file) ?? null) === object, `Committed evidence changed: ${file}`);
    }
  });
  const commit = git(["rev-parse", "HEAD"]);
  const result = saved ?? { ...identity, commit, predecessors: remotes, files: snapshot.map(item => item.file) };
  if (state) writeJson(state, { ...result, ci: { status: "prepared" } });
  await measure("close:push", () => retryTransient(async () => {
    const dev = remoteHead("dev"), main = remoteHead("main");
    if (dev === commit && main === commit) return;
    requireCheck(dev === remotes.dev && main === remotes.main && git(["rev-parse", "HEAD"]) === commit,
      "Remote changed while waiting; retry closing from its actual predecessor.");
    git(["push", "--atomic", remote, `${commit}:refs/heads/dev`, `${commit}:refs/heads/main`]);
  }, sleep));
  return result;
}

async function main() {
  const { values } = parseArgs({ options: { tag: { type: "string" }, progress: { type: "string" }, "from-version": { type: "string", multiple: true },
    documents: { type: "string" }, "documents-sha256": { type: "string" }, submit: { type: "boolean" }, "cancel-run": { type: "string" }, "keep-run": { type: "string" } } });
  const root = resolve(import.meta.dirname, "../.."), repo = "zhshenry/ai-bot", git = gitAt(root);
  const api = endpoint => retryTransient(async () => JSON.parse(await command(root, ["gh", "api", endpoint])));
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
  await measure("close:fetch", () => retryTransient(() => git(["fetch", "origin", "dev", "main"])));
  const state = join(root, ".aibot-scratch/verify-evidence/release-progress", tag, "close.json");
  const reviewed = values.documents ? readFileSync(values.documents) : undefined;
  requireCheck((reviewed && hashBytes(reviewed)) === values["documents-sha256"], "Reviewed document list changed.");
  const scope = closingFiles(root, record, reviewed ? JSON.parse(reviewed.toString("utf8")) : undefined);
  const result = await submitClose({ root, git, record, read, measure, state, scope });
  const save = ci => writeJson(state, { ...result, ci });
  save({ status: "waiting" });
  const ci = await measure("close:documentation-ci", () => waitForDocumentationCi({ sha: result.commit, read }));
  for (const branch of ["dev", "main"]) requireCheck((await retryTransient(() => git(["ls-remote", "origin", `refs/heads/${branch}`]))).split(/\s/)[0] === result.commit,
    "Remote changed during documentation CI.");
  save({ status: "passed", ...ci });
  console.log(`One documentation commit and its documentation-only CI passed: ${result.commit}.`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) main().catch(error => { console.error(error.message); process.exitCode = 1; });
