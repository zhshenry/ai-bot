import { existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { verifyNotes } from "./notes.mjs";
import { checkHandoffs } from "./handoff.mjs";
import { retryTransient } from "./close-ci.mjs";
import { gitAt, pendingDocs } from "./close-release.mjs";
import { inspectReleaseFiles } from "./release-assets.mjs";
import { validateCiProof } from "./release-progress.mjs";
import { command, git, hash, inside, readJson, writeJson } from "./runner-io.mjs";

const repo = "zhshenry/ai-bot", workflow = ".github/workflows/ai-bot-release-verification.yml";
const originPattern = /^(?:https:\/\/github\.com\/|git@github\.com:)zhshenry\/ai-bot(?:\.git)?$/;
const placeholderNames = ["tag", "version", "candidate", "releaseUrl", "ciUrl", "draftUrl", "publicUrl", "upgrades", "scopes"];

export function requestedRun(runs, requestId, candidate) {
  const matches = runs.filter(run => run.path === workflow && run.head_sha === candidate && run.display_title?.endsWith(requestId));
  if (matches.length > 1) throw new Error("Duplicate verification request IDs; preserve both runs and reconcile.");
  return matches[0]?.id;
}

export async function syncDevelopment({candidate, ciRun, runGit, read, cancel, checkpoint, parallel = false, sleep = delay}) {
  const keep = await read(`/actions/runs/${ciRun}`);
  if (keep.head_sha !== candidate || keep.status !== "completed" || keep.conclusion !== "success" || keep.repository?.full_name !== repo) throw new Error("Synchronize development only after the candidate verification has passed.");
  const developmentHead = async () => (await runGit(["ls-remote", "origin", "refs/heads/dev"])).split(/\s/)[0];
  const advanced = async sha => {
    if (!parallel || sha === candidate || !/^[a-f0-9]{40}$/.test(sha)) return false;
    await retryTransient(() => runGit(["fetch", "--no-tags", "origin", "dev"]), sleep);
    return await runGit(["merge-base", candidate, sha]) === candidate;
  };
  const previous = await retryTransient(developmentHead, sleep);
  if (!/^[a-f0-9]{40}$/.test(previous)) throw new Error("Remote development branch is missing.");
  if (checkpoint && previous === checkpoint.commit) {
    if (checkpoint.candidate !== candidate || previous !== await runGit(["rev-parse", "HEAD"]) ||
        previous !== (await runGit(["ls-remote", "origin", "refs/heads/main"])).split(/\s/)[0]) throw new Error("Closing checkpoint differs from development or production.");
    await runGit(["merge-base", "--is-ancestor", candidate, previous]);
    return { previous, candidate, cancelled: [], resumed: true };
  }
  if (await advanced(previous)) return {previous, candidate, cancelled: []};
  if (previous !== candidate) {
    await runGit(["merge-base", "--is-ancestor", previous, candidate]);
    await retryTransient(async () => {
      const current = await developmentHead();
      if (current === candidate || await advanced(current)) return;
      if (current !== previous) throw new Error("Remote development changed before synchronization.");
      await runGit(["push", "origin", `${candidate}:refs/heads/dev`]);
    }, sleep);
  }
  const cancelled = [];
  if (keep.path === ".github/workflows/ci.yml") for (let attempt = 0; attempt < 6; attempt++) {
    const {workflow_runs: runs} = await read(`/actions/workflows/ci.yml/runs?head_sha=${candidate}&per_page=100`);
    const duplicates = runs.filter(run => run.id !== ciRun && run.head_sha === candidate && run.head_branch === "dev" && run.path === keep.path);
    if (duplicates.length) {
      for (const run of duplicates.filter(run => run.status !== "completed")) {await cancel(run.id, ciRun); cancelled.push(run.id);}
      break;
    }
    if (previous === candidate) break;
    await sleep(1_000);
  }
  const current = await retryTransient(developmentHead, sleep);
  if (current !== candidate && !await advanced(current)) throw new Error("Remote development changed while synchronizing.");
  return {previous, candidate, cancelled};
}

function templateText(bytes) {
  const text = bytes.toString("utf8");
  const remaining = text.replace(/\{\{release\.([A-Za-z]+)\}\}/g, (_, name) => {
    if (!placeholderNames.includes(name)) throw new Error(`Unknown closing placeholder: ${name}`);
    return "";
  });
  if (remaining.includes("{{release.")) throw new Error("Unrecognized closing placeholder.");
  return text;
}

export function renderDocuments({ plan, planRoot, variables, apply = false }) {
  const names = new Set();
  const documents = plan.closing.documents.map(document => {
    if (!document.path?.startsWith("docs/") || !document.path.endsWith(".md") || names.has(document.path)) throw new Error("Closing documents must be unique reviewed Markdown files in docs/.");
    names.add(document.path);
    const path = inside(plan.closing.root, document.path), source = readFileSync(inside(planRoot, document.template));
    if (hash(source) !== document.templateSha256 || document.expectedSha256 !== null && !/^[a-f0-9]{64}$/.test(document.expectedSha256)) throw new Error(`Reviewed template changed: ${document.path}`);
    const bytes = Buffer.from(templateText(source).replace(/\{\{release\.([A-Za-z]+)\}\}/g, (_, name) => {
      if (!(name in variables)) throw new Error(`Unknown closing placeholder: ${name}`);
      return variables[name];
    }));
    const current = existsSync(path) ? hash(readFileSync(path)) : null;
    if (current !== document.expectedSha256 && current !== hash(bytes)) throw new Error(`Closing document was edited by another writer: ${document.path}`);
    return {path, bytes};
  });
  if (apply) for (const {path, bytes} of documents) { mkdirSync(dirname(path), {recursive: true}); writeFileSync(path, bytes); }
  return documents;
}

export async function waitForWorkflow({ runId, candidate, paths, read, sleep = delay }) {
  for (;;) {
    const run = await read(`/actions/runs/${runId}`);
    if (run.id !== runId || run.repository?.full_name !== repo || run.head_repository?.full_name !== repo || run.head_sha !== candidate || !paths.includes(run.path)) throw new Error("Workflow source differs from the frozen candidate.");
    if (run.status === "completed") {
      if (run.conclusion !== "success") throw new Error(`Workflow ${runId} finished with ${run.conclusion}; its evidence is preserved.`);
      return run;
    }
    console.log(`Waiting for workflow ${runId}: ${run.status}`);
    await sleep(10_000);
  }
}

export function copyOriginals(sourceRoot, sourceRelative, targetRoot, targetRelative = sourceRelative) {
  const source = inside(sourceRoot, sourceRelative), target = inside(targetRoot, targetRelative);
  if (!existsSync(source)) return;
  if (lstatSync(source).isDirectory()) {
    for (const child of readdirSync(source)) copyOriginals(sourceRoot, `${sourceRelative}/${child}`, targetRoot, `${targetRelative}/${child}`);
    return;
  }
  if (!lstatSync(source).isFile()) throw new Error(`Archive requires a regular file: ${source}`);
  const bytes = readFileSync(source);
  if (existsSync(target) && hash(readFileSync(target)) !== hash(bytes)) throw new Error(`Preserve differing archived original: ${target}`);
  mkdirSync(dirname(target), {recursive: true});
  if (!existsSync(target)) writeFileSync(target, bytes, {flag: "wx"});
  if (hash(readFileSync(target)) !== hash(bytes)) throw new Error(`Archived bytes differ: ${target}`);
}

export function closingVerified({ci, commit, developmentCommit}) {
  return ci?.status === "passed" && ci.sha === commit &&
    (!developmentCommit || developmentCommit === commit || ci.development?.sha === developmentCommit);
}

export function releaseDriver({root, plan, planRoot, parallel = false}) {
  const version = plan.tag.slice(1), devRoot = resolve(plan.closing.root);
  const progressFile = join(root, ".aibot-scratch/verify-evidence/release-progress", plan.tag, "progress.json");
  const logRoot = join(devRoot, ".aibot-scratch/verify-evidence/release-progress", plan.tag, "logs");
  const read = endpoint => retryTransient(async () => JSON.parse(await command(root, ["gh", "api", `repos/${repo}${endpoint}`])));
  const run = (args, name, cwd = root) => command(cwd, ["pnpm", ...args], join(logRoot, name + ".log"), {
    ...(args[0] === "release:preflight" ? {AI_BOT_VITEST_WORKERS: "1"} : {}),
    ...(["preflight", "build", "asset-check"].includes(name) ? {GH_TOKEN: undefined, GITHUB_TOKEN: undefined} : {}),
  });
  const progress = () => readJson(progressFile);
  const handoffs = async () => {
    const receipts = plan.handoffs.map(file => resolve(planRoot, file));
    await verifyNotes(root, version, receipts);
    return checkHandoffs({root, candidate: plan.candidate, base: plan.base, receipts, verifyWindows: proof});
  };
  const sourceUnchanged = async cwd => {
    await git(cwd, ["merge-base", "--is-ancestor", plan.candidate, "HEAD"]);
    if ((await git(cwd, ["diff", "--name-only", "--no-renames", "-z", plan.candidate, "HEAD"])).split("\0").filter(Boolean).some(file => !file.startsWith("docs/"))) throw new Error("Development advanced with source changes; preserve them and reconcile closing.");
  };
  const closingScope = async () => {
    if (await git(devRoot, ["branch", "--show-current"]) !== "dev" || !originPattern.test(await git(devRoot, ["remote", "get-url", "origin"]))) throw new Error("Close on the product development checkout.");
    await sourceUnchanged(devRoot);
    const declared = new Set(plan.closing.documents.map(document => document.path));
    const evidence = `docs/requirements/shared/rel002-release-and-issue-workflow/evidence/release-${plan.tag}-`;
    const local = gitAt(devRoot);
    const staged = local(["diff", "--cached", "--name-only", "--no-renames", "-z"]).split("\0").filter(Boolean);
    for (const {file} of pendingDocs(devRoot, local)) {
      if (declared.has(file) || file.startsWith(evidence) || file === "docs/requirements/shared/rel002-release-and-issue-workflow/evidence/.gitattributes") continue;
      if (staged.includes(file) || file.endsWith(".gitattributes")) throw new Error(`Unreviewed pending document is preserved: ${file}`);
    }
  };
  const assets = () => inspectReleaseFiles(join(root, "release"), version);
  const release = async () => {
    const p = progress(), remote = await read(`/releases/${p.releaseId}`);
    const built = await assets();
    if (p.assets.length !== built.length || !p.assets.every(asset => built.some(item => item.name === asset.name && item.size === asset.size && item.sha256 === asset.sha256))) throw new Error("Publisher progress differs from the accepted local build.");
    if (p.candidate !== plan.candidate || remote.tag_name !== plan.tag || remote.prerelease !== true || remote.assets.length !== p.assets.length ||
        !p.assets.every(asset => remote.assets.some(item => item.name === asset.name && item.state === "uploaded" && item.size === asset.size && item.digest === `sha256:${asset.sha256}`))) throw new Error("Remote release differs from the frozen assets.");
    return remote;
  };
  const proof = async () => {
    const run = await read(`/actions/runs/${plan.ciRun}`);
    const [{jobs}, {artifacts}] = await Promise.all([read(`/actions/runs/${plan.ciRun}/attempts/${run.run_attempt}/jobs?per_page=100`), read(`/actions/runs/${plan.ciRun}/artifacts?per_page=100`)]);
    const verified = validateCiProof({run, jobs, artifacts, candidate: plan.candidate, repo});
    const current = await read(`/actions/runs/${plan.ciRun}`);
    if (current.run_attempt !== run.run_attempt || current.conclusion !== "success") throw new Error("CI attempt changed during verification.");
    return verified;
  };
  const variables = state => ({tag: plan.tag, version, candidate: plan.candidate, releaseUrl: `https://github.com/${repo}/releases/tag/${plan.tag}`,
    ciUrl: `https://github.com/${repo}/actions/runs/${plan.ciRun}`, draftUrl: `https://github.com/${repo}/actions/runs/${state.requests.draft.runId}`,
    publicUrl: `https://github.com/${repo}/actions/runs/${state.requests.published.runId}`,
    upgrades: plan.fromVersions.map(from => `- ${from} → ${version}: https://github.com/${repo}/actions/runs/${state.requests[`upgrade-${from}`].runId}`).join("\n"),
    scopes: state.steps.handoffs.result.map(item => `- ${item.requirement}: ${item.scope}${item.remaining.length ? `；遗留：${item.remaining.join("；")}` : ""}`).join("\n")});
  const authorizeCandidate = async (closing = false) => {
    if (process.env.AI_BOT_RELEASE_APPROVED_SHA !== plan.candidate || !originPattern.test(await git(root, ["remote", "get-url", "origin"])) ||
        await git(root, ["branch", "--show-current"]) !== "main" || await git(root, ["rev-parse", "HEAD"]) !== plan.candidate || await git(root, ["status", "--porcelain"])) throw new Error("Execute only the already authorized exact clean main candidate.");
    const main = (await git(root, ["ls-remote", "origin", "refs/heads/main"])).split(/\s/)[0];
    if (main !== plan.candidate) {
      if (!closing) throw new Error("Remote main changed before release.");
      await sourceUnchanged(devRoot);
      if (main !== await git(devRoot, ["rev-parse", "HEAD"])) throw new Error("Closing main differs from development.");
    }
    if (readJson(join(root, "package.json")).version !== version) throw new Error("Package version differs from the plan.");
  };
  return {
    authorizeFrozen: () => authorizeCandidate(),
    async authorize({closing = false} = {}) {
      await authorizeCandidate(closing);
      await closingScope();
      for (const document of plan.closing.documents) {
        const text = readFileSync(inside(planRoot, document.template));
        if (hash(text) !== document.templateSha256) throw new Error("Reviewed closing template changed.");
        templateText(text);
        if (!closing) {
          const target = inside(devRoot, document.path);
          if ((existsSync(target) ? hash(readFileSync(target)) : null) !== document.expectedSha256) throw new Error(`Closing input changed: ${document.path}`);
        }
      }
    },
    handoffs,
    async checkHandoffs(expected) { if (JSON.stringify(await handoffs()) !== JSON.stringify(expected)) throw new Error("Handoff receipts changed after acceptance."); },
    async preflight() {
      const matrix = {include: Array.from({length: 8}, (_, i) => ({os: "windows-2022", shard: i + 1, shards: 8, files: ""}))};
      await run(["release:preflight", "--phase", "full", "--base", plan.base, "--windows-matrix", JSON.stringify(matrix)], "preflight");
      const report = readJson(join(root, ".aibot-scratch/verify-evidence/release-preflight/report.json"));
      if (report.status !== "passed" || report.candidate !== plan.candidate || report.dirty || report.base !== plan.base) throw new Error("Preflight did not verify this clean frozen candidate.");
      return {candidate: report.candidate, finishedAt: report.finishedAt};
    },
    async windows() { await waitForWorkflow({runId: plan.ciRun, candidate: plan.candidate, paths: [".github/workflows/ci.yml", ".github/workflows/ai-bot-acceptance.yml"], read}); return proof(); },
    async checkWindows(saved) { if (JSON.stringify(await proof()) !== JSON.stringify(saved)) throw new Error("Full Windows proof changed."); },
    async tag() {
      const refs = (await git(root, ["ls-remote", "origin", `refs/tags/${plan.tag}`, `refs/tags/${plan.tag}^{}`])).split(/\r?\n/).filter(Boolean);
      if (refs.length) { if (refs.at(-1).split(/\s/)[0] !== plan.candidate) throw new Error("Existing remote tag belongs to another candidate."); return plan.tag; }
      const local = await git(root, ["tag", "--list", plan.tag]);
      if (local) { if (await git(root, ["rev-parse", `${plan.tag}^{commit}`]) !== plan.candidate) throw new Error("Existing local tag differs."); }
      else await git(root, ["tag", "-a", plan.tag, plan.candidate, "-m", `AI Bot ${plan.tag}`]);
      await git(root, ["push", "origin", `refs/tags/${plan.tag}`]); return plan.tag;
    },
    async checkBuildTarget() {
      if ((await read("/releases?per_page=100")).some(item => item.tag_name === plan.tag) || existsSync(join(root, "release", `AI-Bot-${version}-setup.exe`))) throw new Error("This version already has release/build bytes; preserve their original state instead of rebuilding.");
    },
    async build() {
      await this.checkBuildTarget();
      await run(["release:build:win"], "build"); await run(["release:dry-run"], "asset-check");
      if (await git(root, ["status", "--porcelain"])) throw new Error("Build changed tracked inputs; preserve its assets and reconcile.");
      return assets();
    },
    async checkAssets(expected) {
      const identity = items => items.map(({name, size, sha256}) => ({name, size, sha256}));
      if (JSON.stringify(identity(await assets())) !== JSON.stringify(identity(expected))) throw new Error("Frozen build assets changed.");
    },
    upload: () => run(["release:upload", "--ci-run", String(plan.ciRun)], "upload"),
    async findVerification(request) {
      for (let attempt = 0; attempt <= (request.status === "prepared" ? 0 : 10); attempt++) {
        const {workflow_runs: runs} = await read(`/actions/workflows/ai-bot-release-verification.yml/runs?event=workflow_dispatch&head_sha=${plan.candidate}&per_page=100`);
        const id = requestedRun(runs, request.id, plan.candidate);
        if (id) return id;
        if (request.status !== "prepared" && attempt < 10) await delay(2_000);
      }
    },
    dispatchVerification(request) {
      const file = join(logRoot, `${request.id}.json`); mkdirSync(logRoot, {recursive: true});
      writeFileSync(file, JSON.stringify({ref: "main", inputs: {tag: plan.tag, request_id: request.id, ...request.inputs}}));
      return command(root, ["gh", "api", "--method", "POST", `repos/${repo}/actions/workflows/ai-bot-release-verification.yml/dispatches`, "--input", file]);
    },
    waitVerification: runId => waitForWorkflow({runId, candidate: plan.candidate, paths: [workflow], read}),
    async acceptDraft(runId) { await run(["release:verify-draft", "--actions-run", String(runId)], "draft-acceptance"); return {runId, bundleSha256: progress().verification.draft.installedBundleSha256}; },
    async publish() { if ((await release()).draft) await run(["release:publish"], "publish"); return (await release()).html_url; },
    async acceptPublic(published, upgrades) {
      await run(["release:verify", "--actions-run", String(published)], "public-acceptance");
      for (const [index, runId] of upgrades.entries()) {
        await run(["release:verify", "--upgrade-run", String(runId)], `upgrade-${plan.fromVersions[index]}`);
        if (progress().upgrades?.[plan.fromVersions[index]]?.runId !== runId) throw new Error("Upgrade receipt belongs to a different source version.");
      }
      return {published, upgrades};
    },
    async close(state) {
      await closingScope(); await release();
      const stateFile = join(dirname(logRoot), "close.json");
      const checkpoint = existsSync(stateFile) ? readJson(stateFile) : undefined;
      if (checkpoint && (checkpoint.tag !== plan.tag || checkpoint.candidate !== plan.candidate || checkpoint.releaseId !== progress().releaseId))
        throw new Error("Closing checkpoint belongs to another release.");
      const sourceSync = await syncDevelopment({candidate: plan.candidate, ciRun: plan.ciRun, checkpoint, parallel,
        runGit: args => git(devRoot, args), read,
        cancel: (id, keep) => run(["release:close", "--cancel-run", String(id), "--keep-run", String(keep)], `cancel-ci-${id}`, devRoot)});
      const rebuilding = parallel && checkpoint?.ci?.status === "prepared" && await git(devRoot, ["rev-parse", "HEAD"]) === plan.candidate;
      const documents = renderDocuments({plan, planRoot, variables: variables(state), apply: !checkpoint || rebuilding});
      const reviewed = join(dirname(logRoot), "reviewed-documents.json");
      const files = documents.map(({bytes}, index) => ({path: plan.closing.documents[index].path, sha256: hash(bytes)}));
      writeJson(reviewed, files);
      const digest = hash(JSON.stringify(files, null, 2) + "\n");
      copyOriginals(root, ".aibot-scratch/verify-evidence/release-actions/cache", devRoot);
      await run(["release:close", "--tag", plan.tag, "--progress", progressFile, "--documents", reviewed, "--documents-sha256", digest, ...plan.fromVersions.flatMap(from => ["--from-version", from]), ...(parallel ? ["--parallel-dev"] : []), "--submit"], "close", devRoot);
      return {...readJson(stateFile), sourceSync};
    },
    async authorizeCleanup() {
      if (process.env.AI_BOT_RELEASE_APPROVED_SHA !== plan.candidate || !originPattern.test(await git(devRoot, ["remote", "get-url", "origin"])) ||
          await git(devRoot, ["branch", "--show-current"]) !== "dev") throw new Error("Cleanup requires the authorized candidate and product development checkout.");
      const closed = readJson(join(devRoot, ".aibot-scratch/verify-evidence/release-progress", plan.tag, "close.json"));
      if (!closingVerified(closed)) throw new Error("Closing CI has not passed.");
      await git(devRoot, ["merge-base", "--is-ancestor", plan.candidate, closed.commit]);
      await git(devRoot, ["merge-base", "--is-ancestor", closed.commit, "HEAD"]);
    },
    async cleanup(expected) {
      const owned = relative(realpathSync(resolve(homedir(), ".codex/worktrees")), existsSync(root) ? realpathSync(root) : resolve(root));
      if (!owned || isAbsolute(owned) || owned.startsWith("..") || resolve(root) === devRoot) throw new Error("Cleanup only removes the separate owned release worktree under Codex worktrees.");
      const archive = join(devRoot, ".aibot-scratch/archive", plan.tag); mkdirSync(archive, {recursive: true});
      if (existsSync(root)) {
        if (!lstatSync(join(root, ".git")).isFile() || await git(root, ["status", "--porcelain"]) || await git(root, ["rev-parse", "HEAD"]) !== plan.candidate || await git(root, ["branch", "--show-current"]) !== "main") throw new Error("Preserve unexpected worktree changes before cleanup.");
        for (const asset of expected) if (hash(readFileSync(inside(root, `release/${asset.name}`))) !== asset.sha256) throw new Error("Original build bytes changed before cleanup.");
        for (const file of ["release/metadata", ".aibot-scratch/verify-evidence", ...expected.map(asset => `release/${asset.name}`)]) copyOriginals(root, file, archive);
      }
      const archived = readJson(join(archive, ".aibot-scratch/verify-evidence/release-progress", plan.tag, "progress.json"));
      if (archived.candidate !== plan.candidate || archived.tag !== plan.tag) throw new Error("Archived publisher identity differs.");
      for (const asset of expected) if (hash(readFileSync(inside(archive, `release/${asset.name}`))) !== asset.sha256) throw new Error("Archived original build bytes differ.");
      process.chdir(devRoot);
      if (existsSync(root)) await git(devRoot, ["worktree", "remove", "--force", root]);
      if (await git(devRoot, ["branch", "--list", "main"])) {
        if (await git(devRoot, ["rev-parse", "main"]) !== plan.candidate) throw new Error("Preserve the changed local main branch.");
        await git(devRoot, ["branch", "-d", "main"]);
      }
      return {archive, branches: await git(devRoot, ["branch", "--format=%(refname:short)"]), worktrees: await git(devRoot, ["worktree", "list", "--porcelain"])};
    },
  };
}
