import { existsSync, readFileSync } from "node:fs";
import { git, hash, inside } from "./runner-io.mjs";
import { fullWindowsMatrix } from "./preflight.mjs";

const register = "docs/requirements/README.md";
const shared = new Set([register, "src/locales/en.json", "src/locales/zh.json", "src/locales/source-hashes.json"]);

export function splitShared(inputs) {
  const result = [], batches = new Map();
  for (const input of inputs) {
    const own = input.files.filter(file => !shared.has(file));
    if (!own.length || own.length === input.files.length) result.push(input);
    else {
      result.push({...input, files: own});
      if (!batches.has(input.base)) batches.set(input.base, {files: new Set(), windowsMatrix: input.windowsMatrix});
      const batch = batches.get(input.base);
      if (!fullWindowsMatrix(input.windowsMatrix)) batch.windowsMatrix = undefined;
      for (const file of input.files) if (shared.has(file)) batch.files.add(file);
    }
  }
  for (const [base, {files, windowsMatrix}] of batches) result.push({
    requirement: "REL002", scope: "本批共享语言资源与需求总表", files: [...files], checks: [["pnpm", "i18n:check"]],
    ...(base !== undefined ? {base} : {}), ...(fullWindowsMatrix(windowsMatrix) ? {windowsMatrix} : {}),
    releaseNotes: {internalReason: "汇总共享文件，功能说明保留在各需求交接。"}});
  return result;
}

function entries(file, text) {
  if (file === register) return new Map(text.split(/\r?\n/).filter(Boolean).map(line => [hash(line), true]));
  return new Map(Object.entries(JSON.parse(text || "{}")).map(([key, value]) => [key, hash(JSON.stringify(value))]));
}

function values(root, file) {
  const path = inside(root, file);
  return entries(file, existsSync(path) ? readFileSync(path, "utf8") : "");
}

export async function sharedChanges(root, base, files) {
  const result = {};
  for (const file of files.filter(name => shared.has(name))) {
    const tracked = await git(root, ["ls-tree", base, "--", file]);
    const before = entries(file, tracked ? await git(root, ["show", base + ":" + file]) : "");
    const now = values(root, file);
    result[file] = [...new Set([...before.keys(), ...now.keys()])].filter(key => before.get(key) !== now.get(key))
      .map(key => [key, now.get(key) ?? null]);
  }
  return result;
}

export function sharedConflicts(root, file, changes) {
  if (!shared.has(file) || !changes?.length) return;
  const now = values(root, file);
  return changes.filter(([key, value]) => (now.get(key) ?? null) !== value).map(([key]) => key);
}
