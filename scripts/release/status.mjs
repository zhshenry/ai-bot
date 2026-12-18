import { existsSync, globSync, readFileSync, statSync } from "node:fs";
import { relative, resolve, sep } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { verifiedHandoff } from "./handoff.mjs";
import { sharedConflicts } from "./handoff-shared.mjs";
import { git, hash, inside, readJson, writeJson } from "./runner-io.mjs";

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
  const {values} = parseArgs({options: {base: {type: "string"}, report: {type: "string"}}});
  const root = resolve(import.meta.dirname, "../..");
  const base = values.base ?? await git(root, ["describe", "--tags", "--match", "v*", "--abbrev=0", "HEAD"]);
  const since = Number(await git(root, ["show", "-s", "--format=%ct", base + "^{commit}"])) * 1000;
  const paths = globSync([".aibot-scratch/verify-evidence/**/receipt.json", "docs/requirements/**/receipt.json"],
    {cwd: root, exclude: ["**/node_modules/**", "**/.git/**", "**/readiness-test-*/**"]});
  const receipts = paths.map(file => inside(root, file.replaceAll("\\", "/"))).filter(file => statSync(file).mtimeMs >= since);
  const status = await releaseStatus(root, base, receipts);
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
