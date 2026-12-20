import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { createReadStream, createWriteStream, existsSync, lstatSync, mkdirSync, mkdtempSync, renameSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { setTimeout as delay } from "node:timers/promises";
import { requireCheck } from "./release-assets.mjs";

const LIMIT = 128 * 1024 * 1024;
const transient = error => !/HTTP (?:401|403|404)|forbidden|unauthori[sz]ed|SHA256 mismatch/i.test(error.message) &&
  /TLS|handshake|ECONNRESET|ETIMEDOUT|timeout|unexpected EOF|HTTP 50[234]/i.test(error.message);
const safeError = text => text.replace(/https?:\/\/[^\s]+/g, "[download URL]").slice(0, 2000);
const identity = (repo, run, artifact) => JSON.stringify([repo, run.id, run.run_attempt, run.head_sha, run.path, artifact.id, artifact.name, artifact.size_in_bytes, artifact.digest]);

export function ensureEvidenceDirectory(root, directory) {
  const path = relative(resolve(root), resolve(directory));
  requireCheck(path && !isAbsolute(path) && path !== ".." && !path.startsWith(".." + sep) && !resolve(directory).startsWith("\\\\"), "Evidence directory must stay in the workspace.");
  let current = resolve(root);
  for (const part of path.split(sep)) {
    current = join(current, part);
    if (!existsSync(current)) mkdirSync(current);
    const entry = lstatSync(current);
    requireCheck(entry.isDirectory() && !entry.isSymbolicLink(), "Evidence parent must not be a symbolic link or junction.");
  }
}

export async function downloadArtifact(endpoint, file, { command = process.platform === "win32" ? "gh.exe" : "gh", args = ["api", endpoint], firstByteMs = 30_000, stallMs = 30_000 } = {}) {
  const child = spawn(command, args, { windowsHide: true, stdio: ["ignore", "pipe", "pipe"] });
  let timer, failure, stderr = "", size = 0;
  const arm = ms => {
    clearTimeout(timer);
    timer = setTimeout(() => { failure = new Error(`Artifact download ${size ? "stalled-read" : "first-byte"} timeout.`); child.kill(); }, ms);
  };
  const closed = new Promise((resolve, reject) => {
    child.once("error", reject);
    child.once("close", code => code === 0 && !failure ? resolve() : reject(failure ?? new Error(safeError(stderr) || `Artifact download exited ${code}.`)));
  });
  child.stderr.on("data", chunk => { if (stderr.length < 2000) stderr += chunk; });
  arm(firstByteMs);
  const meter = new Transform({ transform(chunk, encoding, next) {
    arm(stallMs); size += chunk.length;
    next(size > LIMIT ? new Error("Artifact ZIP exceeds the evidence limit.") : null, chunk);
  } });
  try { await Promise.all([pipeline(child.stdout, meter, createWriteStream(file, { flags: "wx" })), closed]); }
  catch (error) { child.kill(); await closed.catch(() => {}); throw error; }
  finally { clearTimeout(timer); }
}

async function sha256(file) {
  const hash = createHash("sha256");
  for await (const chunk of createReadStream(file)) hash.update(chunk);
  return hash.digest("hex");
}

export async function extractArtifact(zip, parent, limit = LIMIT) {
  const unzipper = createRequire(import.meta.resolve("electron/package.json"))("unzipper");
  const archive = await unzipper.Open.file(zip), names = new Set();
  let total = 0;
  requireCheck(archive.files.length > 0 && archive.files.length <= 1000, "Invalid artifact entry count.");
  for (const entry of archive.files) {
    const name = entry.path.replace(/\/$/, ""), mode = (entry.externalFileAttributes >>> 16) & 0xf000;
    requireCheck(name && name.split("/").every(part => part && part !== "." && part !== ".." && !/[\\:<>"|?*]|[. ]$/.test(part) &&
      !/^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\.|$)/i.test(part) && [...part].every(character => character.charCodeAt(0) >= 32)) &&
      !names.has(name.toLowerCase()) && [0, 0x4000, 0x8000].includes(mode), "Unsafe or duplicate artifact path.");
    names.add(name.toLowerCase()); total += entry.uncompressedSize;
    requireCheck(total <= limit && entry.uncompressedSize <= limit, "Artifact contents exceed the evidence limit.");
  }
  mkdirSync(parent, { recursive: true });
  const directory = mkdtempSync(join(parent, "artifact-"));
  try {
    for (const entry of archive.files) {
      const file = join(directory, entry.path);
      if (entry.type === "Directory") { mkdirSync(file, { recursive: true }); continue; }
      mkdirSync(dirname(file), { recursive: true });
      let size = 0;
      const meter = new Transform({ transform(chunk, encoding, next) {
        size += chunk.length;
        next(size > entry.uncompressedSize ? new Error("Artifact entry size mismatch.") : null, chunk);
      } });
      await pipeline(entry.stream(), meter, createWriteStream(file, { flags: "wx" }));
      requireCheck(size === entry.uncompressedSize, "Artifact entry size mismatch.");
    }
    return directory;
  } catch (error) { rmSync(directory, { recursive: true, force: true }); throw error; }
}

export async function collectArtifact({ root, repo, run, artifact, authenticate, transfer = downloadArtifact, sleep = delay }) {
  requireCheck(/^[\w-]+\/[\w.-]+$/.test(repo) && ![".", ".."].includes(repo.split("/")[1]) && Number.isSafeInteger(artifact.id) && artifact.id > 0 &&
    /^sha256:[a-f0-9]{64}$/.test(artifact.digest) && !artifact.expired && artifact.size_in_bytes > 0, "Artifact needs an authenticated ID and SHA256 digest.");
  const digest = artifact.digest.slice(7), source = identity(repo, run, artifact);
  const check = async () => {
    const current = await authenticate();
    requireCheck(current.run.status === "completed" && current.run.conclusion === "success" &&
      current.run.repository?.full_name === repo && current.run.head_repository?.full_name === repo && !current.artifact?.expired &&
      current.artifact && identity(repo, current.run, current.artifact) === source, "Artifact source or run attempt changed.");
  };
  const parent = join(root, ".aibot-scratch/verify-evidence/release-actions");
  const cache = join(parent, "cache", repo, String(run.id), String(run.run_attempt), `${artifact.id}-${digest}.zip`);
  ensureEvidenceDirectory(root, dirname(cache));
  await check();
  if (existsSync(cache)) {
    requireCheck(lstatSync(cache).isFile() && !lstatSync(cache).isSymbolicLink(), "Cached artifact must be a regular file.");
    requireCheck(await sha256(cache) === digest, "Cached artifact SHA256 mismatch; preserve it for diagnosis.");
    await check();
  }
  else {
    for (let attempt = 0; ; attempt++) {
      const partial = join(mkdtempSync(join(dirname(cache), "download-")), "artifact.partial");
      try {
        if (attempt) await check();
        await transfer(`repos/${repo}/actions/artifacts/${artifact.id}/zip`, partial);
        requireCheck(await sha256(partial) === digest, "Downloaded artifact SHA256 mismatch.");
        await check(); renameSync(partial, cache); break;
      } catch (error) {
        if (attempt >= 2 || !transient(error)) throw error;
        await sleep(1000 * 2 ** attempt);
      } finally { rmSync(dirname(partial), { recursive: true, force: true }); }
    }
  }
  return { directory: await extractArtifact(cache, parent), archive: cache, artifactId: artifact.id, digest: artifact.digest };
}
