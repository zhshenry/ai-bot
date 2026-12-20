import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { verifiedHandoff } from "./handoff.mjs";
import { sharedConflicts } from "./handoff-shared.mjs";
import { readPacket, scopeStatus } from "./cloud-input.mjs";
import { releaseVersion } from "./release-version.mjs";
import { git, hash, inside, readJson, writeJson } from "./runner-io.mjs";

export async function developmentStatus(root) {
  const review = {state: "review", message: "无法确认并行开发条件，请与发版会话核对。"};
  try {
    if (await git(root, ["branch", "--show-current"]) !== "dev") return review;
    const trees = await git(root, ["worktree", "list", "--porcelain", "-z"]);
    const main = trees.split("\0\0").map(row => row.split("\0")).filter(row => row.includes("branch refs/heads/main"));
    if (!main.length) return {state: "idle", message: "本地未发现 main 工作树。开发请使用 dev。"};
    if (main.length !== 1 || main[0].some(field => field.startsWith("prunable"))) return review;
    const candidate = main[0].find(field => field.startsWith("HEAD "))?.slice(5);
    if (!/^[a-f0-9]{40}$/.test(candidate)) return review;
    const version = releaseVersion(JSON.parse(await git(root, ["show", candidate + ":package.json"])).version);
    if (!version.prerelease) return review;
    const tag = "v" + version.version;
    const state = ".aibot-scratch/verify-evidence/release-progress/" + tag + "/run.json";
    if (existsSync(inside(root, state))) return review;
    const file = inside(root, state + "." + candidate + ".frozen");
    const cloud = inside(root, state + ".cloud");
    if (existsSync(cloud)) {
      const request = readJson(cloud);
      if (request.mode !== "publish" || request.candidate !== candidate || !existsSync(file)) return review;
    }
    if (!existsSync(file)) return {state: "preparing", tag, candidate, message: "未确认冻结，请先交接，暂缓修改待发布内容。"};
    const saved = readJson(file), bytes = Buffer.from(saved.packet, "base64");
    if (hash(bytes) !== saved.digest || readPacket(bytes, candidate).plan.tag !== tag) return review;
    await git(root, ["merge-base", "--is-ancestor", candidate, "HEAD"]);
    const checkout = main[0][0].slice("worktree ".length);
    if (await git(checkout, ["--no-optional-locks", "status", "--porcelain"]) ||
        await git(checkout, ["rev-parse", "HEAD"]) !== candidate) return review;
    return {state: "frozen", tag, candidate, message: "本地已冻结。核对发版通知中的 SHA 后，可在 dev 开发、提交和推送下一版。"};
  } catch {
    return review;
  }
}

export async function releaseStatus(root, base, receipts) {
  const sha = await git(root, ["rev-parse", "--verify", base + "^{commit}"]);
  const changes = await Promise.all([git(root, ["diff", "--name-only", "--no-renames", "-z", sha, "--"]),
    git(root, ["ls-files", "--others", "--exclude-standard", "-z"])]);
  const files = [...new Set(changes.flatMap(text => text.split("\0").filter(Boolean)))];
  const covered = new Set(), rows = [], current = new Map();
  for (const receipt of receipts) {
    const row = {receipt: relative(root, receipt).replaceAll("\\", "/")};
    rows.push(row);
    try {
      const r = readJson(receipt);
      Object.assign(row, {requirement: r.requirement, scope: r.scope, startedAt: r.startedAt, status: r.status,
        remaining: r.remaining, failed: r.checks?.find(c => c.status === "failed")?.log, error: r.error?.split("\n")[0].slice(0, 220)});
      if (r.status !== "passed") continue;
      row.changed = [];
      for (const entry of r.files) {
        const file = entry.file, path = inside(root, file);
        if (!current.has(file)) current.set(file, existsSync(path) ? hash(readFileSync(path)) : null);
        if (entry.sha256 !== current.get(file)) row.changed.push({file, conflicts: sharedConflicts(root, file, r.shared?.[file])});
      }
      verifiedHandoff(root, receipt);
      if (row.changed.length) row.status = "changed";
      else {
        row.status = "matched";
        row.deferred = r.schema === 3;
        for (const entry of r.files) covered.add(entry.file);
      }
    } catch (error) {
      row.status = "invalid";
      row.error = error.message;
    }
  }
  rows.sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
  return {base: sha, head: await git(root, ["rev-parse", "HEAD"]), at: new Date().toISOString(), files,
    uncovered: files.filter(file => !covered.has(file)), rows};
}

async function main() {
  const {values} = parseArgs({options: {base: {type: "string"}, report: {type: "string"}, scope: {type: "string"}, development: {type: "boolean"}}});
  const root = resolve(import.meta.dirname, "../..");
  const development = await developmentStatus(root);
  if (values.development) return console.log(JSON.stringify(development));
  console.log(development);
  const base = values.base ?? await git(root, ["describe", "--tags", "--match", "v*", "--abbrev=0", "HEAD"]);
  const since = Number(await git(root, ["show", "-s", "--format=%ct", base + "^{commit}"])) * 1000;
  const paths = globSync([".aibot-scratch/verify-evidence/**/receipt.json", "docs/requirements/**/receipt.json"],
    {cwd: root, exclude: ["**/node_modules/**", "**/.git/**", "**/readiness-test-*/**"]});
  const receipts = paths.map(file => inside(root, file.replaceAll("\\", "/"))).filter(file => statSync(file).mtimeMs >= since);
  const status = await releaseStatus(root, base, receipts);
  if (values.scope) {
    const scope = readJson(resolve(root, values.scope));
    status.scope = {wait: scope.wait, ...scopeStatus(scope, status.rows.filter(row => row.status === "matched"))};
    for (const item of status.scope.waiting) console.log("Waiting:", item.requirement, item.scope);
    for (const item of status.scope.outside) console.log("Outside scope:", item.requirement, item.scope);
  }
  const file = inside(root, values.report ?? ".aibot-scratch/verify-evidence/release-status.json");
  if (!file.startsWith(resolve(root, ".aibot-scratch/verify-evidence") + sep) ||
      !file.endsWith(".json") || file.toLowerCase().endsWith("receipt.json") ||
      (values.report && existsSync(file))) throw new Error("Choose a new scratch status report.");
  writeJson(file, status);
  console.log("Development evidence only. Windows and installation gates still required.");
  console.log(status.files.length + " changes, " + status.uncovered.length + " without matching receipts. " + file);
  for (const r of status.rows) console.log(r.requirement, r.status, r.scope, r.receipt);
}
if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) main().catch(error => {console.error(error.message); process.exitCode = 1;});
