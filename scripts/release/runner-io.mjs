import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, lstatSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";
import { promisify } from "node:util";

const exec = promisify(execFile);
export const hash = bytes => createHash("sha256").update(bytes).digest("hex");
export const readJson = file => JSON.parse(readFileSync(file, "utf8"));
export const versionFiles = new Set(["package.json", "server/data-format-released.json"]);
export function versionlessHash(bytes) { const value = JSON.parse(bytes); delete value.version; return hash(JSON.stringify(value)); }

export function writeJson(file, value, move = renameSync) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file + ".partial", JSON.stringify(value, null, 2) + "\n");
  for (let attempt = 0; ; attempt++) {
    try { move(file + ".partial", file); return; }
    catch (error) {
      if (process.platform !== "win32" || !["EPERM", "EBUSY", "EACCES"].includes(error.code) || attempt === 4) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 20);
    }
  }
}

export function inside(root, file) {
  if (typeof file !== "string" || !file || isAbsolute(file) || /[\\:]/.test(file) || [...file].some(character => character.charCodeAt(0) < 32) ||
      file.split("/").some(part => !part || part === "." || part === ".." || part === ".git")) throw new Error(`Expected a repository-relative path: ${file}`);
  let current = resolve(root);
  for (const part of file.split("/")) {
    current = resolve(current, part);
    if (existsSync(current) && lstatSync(current).isSymbolicLink()) throw new Error(`Symbolic path is not accepted: ${file}`);
  }
  return current;
}

export async function command(root, argv, log) {
  const [program, ...args] = argv;
  if (!program || !args.every(arg => typeof arg === "string")) throw new Error("Expected a command argument array.");
  if (program === "pnpm" && !process.env.npm_execpath) throw new Error("Run this entry through pnpm.");
  const executable = program === "pnpm" || program === "node" ? process.execPath : program === "gh" && process.platform === "win32" ? "gh.exe" : program;
  const parameters = program === "pnpm" ? [process.env.npm_execpath, ...args] : args;
  const env = {...process.env};
  // Node 24's test runner passes this marker to children; a nested node --test needs its own context.
  delete env.NODE_TEST_CONTEXT;
  try {
    const result = await exec(executable, parameters, { cwd: root, windowsHide: true, env, timeout: program === "gh" ? 30_000 : undefined, maxBuffer: 32 * 1024 * 1024 });
    if (log) { mkdirSync(dirname(log), { recursive: true }); writeFileSync(log, result.stdout + result.stderr); }
    return result.stdout.trim();
  } catch (error) {
    if (log) { mkdirSync(dirname(log), { recursive: true }); writeFileSync(log, (error.stdout ?? "") + (error.stderr ?? "") + error.message); }
    throw error;
  }
}

export const git = (root, args) => command(root, ["git", ...args]);

export async function snapshot(root, files) {
  const entries = [];
  for (const file of files) {
    const path = inside(root, file);
    if (!existsSync(path)) { entries.push({ file, object: null, sha256: null }); continue; }
    if (!lstatSync(path).isFile()) throw new Error(`Expected a regular file: ${file}`);
    const bytes = readFileSync(path);
    entries.push({ file, object: await git(root, ["hash-object", `--path=${file}`, "--", file]), sha256: hash(bytes),
      ...(versionFiles.has(file) ? {versionlessSha256: versionlessHash(bytes)} : {}) });
  }
  return entries;
}
