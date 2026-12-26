import { createHash } from "node:crypto";
import { createWriteStream, readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pipeline } from "node:stream/promises";
import { z } from "zod";
import { remoteFetch, remoteRoute } from "./github/mcp-network.ts";
import { STANDALONE_DOWNLOAD_TIMEOUT_MS } from "./engine-standalone.ts";

export const runtimeKinds = ["claude", "codex", "grok", "pi"] as const;
export type RuntimeKind = (typeof runtimeKinds)[number];
export const releaseVersion = z.string().regex(/^(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})\.(0|[1-9]\d{0,7})$/);
const maxBytes = 768 * 1024 * 1024;
const size = z.number().int().positive().max(maxBytes);
const sha = z.string().regex(/^[a-fA-F0-9]{64}$/).transform(value => value.toLowerCase());
const client: typeof fetch = (input, init) => {
  const target = String(input);
  const route = remoteRoute(target);
  return (route?.pipe || route?.proxy ? remoteFetch(target, route) : fetch)(input, init);
};

export type RuntimeRelease = {
  kind: RuntimeKind;
  version: string;
  url: string;
  digest: string;
  bytes?: number;
  format: "binary" | "tgz" | "zip";
};
export type ReleaseOptions = {
  platform?: NodeJS.Platform;
  arch?: string;
  fetch?: typeof fetch;
  channel?: () => "stable" | "latest";
};
export function supportedRuntime({ platform = process.platform, arch = process.arch }: ReleaseOptions) {
  return (platform === "win32" || platform === "linux") && (arch === "arm64" || arch === "x64");
}

function claudeChannel() {
  const managed = process.platform === "win32" ? join(process.env.ProgramFiles || "C:\\Program Files", "ClaudeCode") : "/etc/claude-code";
  for (const file of [join(managed, "managed-settings.json"), join(process.env.CLAUDE_CONFIG_DIR || join(homedir(), ".claude"), "settings.json")]) {
    try {
      const settings = JSON.parse(readFileSync(file, "utf8")) as { autoUpdatesChannel?: unknown };
      const value = settings.autoUpdatesChannel;
      if (value === "latest" || value === "stable") return value;
    } catch { continue; }
  }
  return "latest";
}

async function get(url: string, request: typeof fetch, signal: AbortSignal) {
  const init: RequestInit = { headers: { "User-Agent": "AI-Bot" }, credentials: "omit", redirect: "manual", signal };
  let response = await request(url, init);
  if ([301, 302, 303, 307, 308].includes(response.status)) {
    await response.body?.cancel();
    const next = new URL(response.headers.get("location") ?? "", url);
    if (!url.startsWith("https://github.com/") || next.origin !== "https://release-assets.githubusercontent.com"
        || next.username || next.password || next.hash) throw new Error("Unexpected release redirect.");
    response = await request(next.href, init);
  }
  if (response.status !== 200 || !response.body || response.redirected) {
    await response.body?.cancel();
    throw new Error("Release download failed.");
  }
  return response.body;
}

export async function latestRuntime(kind: RuntimeKind, options: ReleaseOptions, parent?: AbortSignal): Promise<RuntimeRelease> {
  if (!supportedRuntime(options)) throw new Error("Unsupported platform.");
  const {platform = process.platform, arch = process.arch, fetch: request = client} = options;
  const win = platform === "win32";
  const timeout = AbortSignal.timeout(30_000);
  const signal = parent ? AbortSignal.any([timeout, parent]) : timeout;
  const text = async (url: string) => {
    const chunks: Uint8Array[] = [];
    let length = 0;
    for await (const chunk of await get(url, request, signal)) {
      if ((length += chunk.length) > 2 * 1024 * 1024) throw new Error("Release metadata is too large.");
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8").trim();
  };
  const json = async (url: string): Promise<unknown> => JSON.parse(await text(url));
  if (kind === "claude") {
    const base = "https://downloads.claude.ai/claude-code-releases/";
    const version = releaseVersion.parse(await text(base + (options.channel ?? claudeChannel)()));
    const platformKey = platform + "-" + arch;
    const manifest = z.object({version: z.literal(version), platforms: z.record(z.string(), z.unknown())})
      .parse(await json(base + version + "/manifest.json"));
    const file = z.object({binary: z.literal(win ? "claude.exe" : "claude"), checksum: sha, size})
      .parse(manifest.platforms[platformKey]);
    return { kind, version, digest: file.checksum, bytes: file.size, format: "binary", url: [base + version, platformKey, file.binary].join("/") };
  }
  if (kind === "grok") {
    const registry = "https://registry.npmjs.org/";
    const name = "grok-" + platform + "-" + arch;
    const pkg = "@xai-official/" + name;
    const main = z.object({version: releaseVersion, optionalDependencies: z.record(z.string(), z.string())})
      .parse(await json(registry + "@xai-official/grok/latest"));
    const version = main.version;
    if (main.optionalDependencies[pkg] !== version) throw new Error("Grok platform version mismatch.");
    const url = registry + pkg + "/-/" + name + "-" + version + ".tgz";
    const file = z.object({ name: z.literal(pkg), version: z.literal(version), dist: z.object({
      tarball: z.literal(url), integrity: z.string().regex(/^sha512-[a-zA-Z0-9+/]{86}==$/),
    }) }).parse(await json(registry + pkg + "/" + version));
    return { kind, version, digest: Buffer.from(file.dist.integrity.slice(7), "base64").toString("hex"), url, format: "tgz" };
  }
  const codex = kind === "codex";
  const repo = codex ? "openai/codex" : "earendil-works/pi";
  const release = z.object({ tag_name: z.string(), draft: z.literal(false), prerelease: z.literal(false),
    assets: z.array(z.object({ name: z.string(), size: z.number() })),
  }).parse(await json("https://api.github.com/repos/" + repo + "/releases/latest"));
  const tag = release.tag_name;
  const version = releaseVersion.parse(tag.slice(codex ? 6 : 1));
  if (tag !== (codex ? "rust-v" : "v") + version) throw new Error("Unexpected release tag.");
  const base = "https://github.com/" + repo + "/releases/download/" + tag + "/";
  const target = (arch === "x64" ? "x86_64" : "aarch64") + (win ? "-pc-windows-msvc" : "-unknown-linux-musl");
  const name = codex ? "codex-package-" + target + ".tar.gz" : "pi-" + (win ? "windows-" + arch + ".zip" : "linux-" + arch + ".tar.gz");
  const bytes = size.parse(release.assets.find(asset => asset.name === name)?.size);
  const sums = await text(base + (codex ? "codex-package_SHA256SUMS" : "SHA256SUMS"));
  const lines = sums.split(/\r?\n/).map(line => line.trim().split(/\s+\*?/)).filter(parts => parts.length === 2 && parts[1] === name);
  if (lines.length !== 1) throw new Error("Missing or ambiguous release checksum.");
  return {kind, version, url: base + name, digest: sha.parse(lines[0][0]), bytes, format: !codex && win ? "zip" : "tgz"};
}

export async function downloadRuntime(release: RuntimeRelease, path: string, options: ReleaseOptions, parent: AbortSignal) {
  const signal = AbortSignal.any([parent, AbortSignal.timeout(STANDALONE_DOWNLOAD_TIMEOUT_MS)]);
  const body = await get(release.url, options.fetch ?? client, signal);
  const hash = createHash(release.kind === "grok" ? "sha512" : "sha256");
  let bytes = 0;
  const budget = release.bytes ?? maxBytes;
  await pipeline(async function* () {
    for await (const chunk of body) {
      if ((bytes += chunk.length) > budget) throw new Error("Unexpected release size.");
      hash.update(chunk);
      yield chunk;
    }
  }, createWriteStream(path, { mode: 0o600, flags: "wx" }), { signal });
  if ((release.bytes && release.bytes !== bytes) || hash.digest("hex") !== release.digest) throw new Error("Release integrity mismatch.");
}
