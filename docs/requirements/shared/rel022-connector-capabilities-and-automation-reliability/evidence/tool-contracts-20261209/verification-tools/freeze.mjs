import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, readFileSync, realpathSync, symlinkSync, unlinkSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

const source = "C:\\Myself\\vibe_coding\\ai_bot";
const target = "C:\\Users\\henry\\.codex\\worktrees\\tool-contracts-20261209\\ai_bot";
const worktreeRoot = "C:\\Users\\henry\\.codex\\worktrees";
if (!target.startsWith(worktreeRoot + sep) || target === source || !existsSync(resolve(target, ".git"))) throw new Error("Not the owned verification worktree.");
const git = (root, args) => execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
if (git(source, ["rev-parse", "HEAD"]) !== git(target, ["rev-parse", "HEAD"])) throw new Error("Verification base changed.");
const files = git(source, ["ls-files", "--cached", "--others", "--exclude-standard", "-z"]).split("\0").filter(Boolean);
const hashes = new Map();
const hash = data => createHash("sha256").update(data).digest("hex");
const copy = file => {
  const destination = resolve(target, file), path = resolve(source, file);
  if (!destination.startsWith(target + sep) || !path.startsWith(source + sep) || isAbsolute(file) || file.split(/[\\/]/).includes(".git")) throw new Error(`Unsafe snapshot path: ${file}`);
  if (!existsSync(path)) { if (existsSync(destination)) unlinkSync(destination);hashes.set(file, null);return; }
  if (!lstatSync(path).isFile()) throw new Error(`Snapshot requires regular tracked files: ${file}`);
  const data = readFileSync(path);mkdirSync(dirname(destination), { recursive: true });writeFileSync(destination, data);hashes.set(file, hash(data));
};
for (const file of files) copy(file);
const refreshed = [];
for (let attempt = 0; attempt < 3; attempt++) {
  const changed = files.filter(file => (existsSync(resolve(source, file)) ? hash(readFileSync(resolve(source, file))) : null) !== hashes.get(file));
  if (!changed.length) break;
  refreshed.push(changed);for (const file of changed) copy(file);
  if (attempt === 2) throw new Error("The workspace did not settle while snapshotting.");
}
const dependencies = resolve(target, "node_modules");
if (existsSync(dependencies)) throw new Error("Do not replace an existing dependency tree.");
symlinkSync(realpathSync(resolve(source, "node_modules")), dependencies, "junction");
const native = resolve(source, ".aibot-scratch/build/native");
if (existsSync(native)) cpSync(native, resolve(target, ".aibot-scratch/build/native"), { recursive: true });
const scratch = resolve(target, ".aibot-scratch/verify-tools/tool-contracts-20261209");mkdirSync(scratch, { recursive: true });
const original = JSON.parse(readFileSync(resolve(source, ".aibot-scratch/verify-tools/tool-contracts-20261209/handoff-input.json"), "utf8"));
const evidence = "docs/requirements/shared/rel022-connector-capabilities-and-automation-reliability/evidence/tool-contracts-20261209";
const record = `${evidence}/frozen-manifest.json`;
const snapshot = { root: target, recordedAt: new Date().toISOString(), base: git(target, ["rev-parse", "HEAD"]), copiedFiles: files.length, refreshed,
  scope: original.files.map(file => ({ file, sha256: hash(readFileSync(resolve(target, file))) })),
  reason: "All ten live checks passed, but parallel connection status translations changed; verify this coherent detached snapshot without stopping other writers.",
};
writeFileSync(resolve(target, record), JSON.stringify(snapshot, null, 2));
const input = { ...original, files: [...original.files, record], scope: original.scope + "；一次性脱离并行写入的冻结快照验证" };
writeFileSync(resolve(scratch, "handoff-input.json"), JSON.stringify(input, null, 2));
writeFileSync(resolve(source, ".aibot-scratch/verify-evidence/tool-contracts-20261209/frozen-copy.json"), JSON.stringify(snapshot, null, 2));
console.log(JSON.stringify({ root: target, files: files.length, refreshed, scopeFiles: input.files.length, dependencyTarget: realpathSync(dependencies) }));
