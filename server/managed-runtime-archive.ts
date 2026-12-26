import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { chmod, lstat, mkdir, readdir, rename } from "node:fs/promises";
import { basename, join } from "node:path";
import { pipeline } from "node:stream/promises";
import { createBrotliDecompress } from "node:zlib";
import { extractZip, readZipDirectory, safeArchivePath } from "./zip-archive.ts";
import type { RuntimeKind, RuntimeRelease } from "./managed-runtime-release.ts";

const maxEntries = 10_000;
const maxExtracted = 1536 * 1024 * 1024;

async function unpackTar(path: string, cwd: string) {
  const tar = await import("tar");
  const seen = new Set<string>();
  let refused = false, bytes = 0;
  await tar.x({
    file: path, cwd, strict: true, preservePaths: false, preserveOwner: false, umask: 0o022,
    filter: (path, entry) => {
      const name = path.replace(/^(?:\.\/)+/u, "").replace(/\/$/u, "");
      const type = "type" in entry ? entry.type : undefined;
      if (!name && type === "Directory") return false;
      if (refused || (type !== "File" && type !== "Directory") || !safeArchivePath(name)
          || seen.has(name.toLowerCase()) || seen.size >= maxEntries || (bytes += entry.size) > maxExtracted) {
        refused = true;
        return false;
      }
      seen.add(name.toLowerCase());
      return true;
    },
  });
  if (refused) throw new Error("Unsafe release archive.");
}

async function filesUnder(root: string) {
  const names = [];
  let size = 0;
  for (const name of await readdir(root, { recursive: true })) {
    const stat = await lstat(join(root, name));
    if (stat.isDirectory()) continue;
    if (!stat.isFile() || !safeArchivePath(name.replaceAll("\\", "/")) || (size += stat.size) > maxExtracted || names.length >= maxEntries)
      throw new Error("Invalid runtime layout.");
    names.push(name);
  }
  return names.sort();
}

export async function inspectRuntime(root: string, kind: RuntimeKind, windows: boolean) {
  const files = await filesUnder(root);
  const names = kind === "codex" && windows ? ["codex", "rg", "codex-command-runner", "codex-windows-sandbox-setup"] : [kind];
  const programs = names.map(name => {
    const matches = files.filter(file => basename(file) === name + (windows ? ".exe" : ""));
    if (matches.length !== 1) throw new Error("Incomplete runtime package.");
    return matches[0];
  });
  const hash = createHash("sha256");
  for (const file of files) {
    const digest = createHash("sha256");
    for await (const chunk of createReadStream(join(root, file))) digest.update(chunk);
    hash.update(file).update("\0").update(digest.digest());
  }
  return { program: programs[0], digest: hash.digest("hex") };
}

export async function unpackRuntime(archive: string, folder: string, release: RuntimeRelease, windows: boolean, signal: AbortSignal) {
  await mkdir(folder, { mode: 0o700 });
  if (release.format === "binary") {
    await rename(archive, join(folder, windows ? "claude.exe" : "claude"));
  } else if (release.format === "zip") {
    const entries = await readZipDirectory(archive, maxEntries);
    if (entries.reduce((sum, entry) => sum + entry.uncompressedBytes, 0) > maxExtracted) throw new Error("Oversized ZIP.");
    await extractZip(archive, folder, {maxEntries});
  } else if (release.kind === "grok") {
    const unpacked = archive + ".parts";
    const file = windows ? "grok.exe" : "grok";
    await mkdir(unpacked);
    await unpackTar(archive, unpacked);
    const compressed = join(unpacked, "package", "bin", file + ".br");
    await mkdir(join(folder, "bin"));
    let size = 0;
    await pipeline(createReadStream(compressed), createBrotliDecompress(), async function* (chunks) {
      for await (const chunk of chunks) {
        if ((size += chunk.length) > maxExtracted) throw new Error("Oversized binary.");
        yield chunk;
      }
    }, createWriteStream(join(folder, "bin", file), {flags:"wx", mode:0o755}), { signal });
  } else {
    await unpackTar(archive, folder);
  }
  signal.throwIfAborted();
  const info = await inspectRuntime(folder, release.kind, windows);
  if (!windows) await chmod(join(folder, info.program), 0o755);
  return info;
}
