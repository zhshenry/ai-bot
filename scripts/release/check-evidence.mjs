import { lstatSync, readdirSync, realpathSync } from "node:fs";
import { resolve, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
const root = fileURLToPath(new URL("../../", import.meta.url));
export function checkEvidence(directory, workspace = root) {
  directory = resolve(directory); workspace = resolve(workspace);
  const path = relative(workspace, directory);
  if (!path || path === ".." || path.startsWith(".." + sep)) throw new Error("Evidence must stay inside the workspace");
  let current = workspace;
  for (const part of path.split(sep)) {
    current = join(current, part);
    if (lstatSync(current).isSymbolicLink()) throw new Error("Evidence parent must not be a symbolic link or junction");
  }
  const canonical = realpathSync(directory), canonicalWorkspace = realpathSync(workspace);
  if (relative(canonicalWorkspace, canonical).startsWith("..")) throw new Error("Evidence resolves outside the workspace");
  let total = 0;
  function walk(path) {
  for (const item of readdirSync(path, { withFileTypes: true })) {
    const file = join(path, item.name), stat = lstatSync(file);
    if (stat.isSymbolicLink()) throw new Error("Evidence must not follow symbolic links or junctions");
    if (item.isDirectory()) walk(file);
    else {
      if (!stat.isFile() || !/\.(png|json|log|md|txt)$/.test(item.name)) throw new Error("Unexpected evidence type: " + item.name);
      if (stat.size > 5_000_000) throw new Error("Evidence file exceeds 5 MB: " + item.name);
      total += stat.size;
    }
  }
  }
  walk(directory);
  if (total > 19_000_000) throw new Error("Evidence exceeds the 19 MB raw / 20 MB uploaded ceiling");
  return total;
}
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) console.log("Evidence bytes: " + checkEvidence(process.argv[2] ?? ".aibot-scratch/verify-evidence/ai-bot-acceptance"));
