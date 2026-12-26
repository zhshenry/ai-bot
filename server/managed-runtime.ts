import { randomUUID } from "node:crypto";
import { lstat, mkdir, mkdtemp, readFile, rename, rm, unlink } from "node:fs/promises";
import { dirname, join } from "node:path";
import { z } from "zod";
import { nativeCliInstallationSource, NATIVE_CLIS } from "../shared/native-cli.ts";
import { writeFileAtomic } from "./atomic.ts";
import { testCliBinary } from "./cli-probe.ts";
import { DATA_DIR } from "./config.ts";
import type { ManagedRuntime } from "./engine-updates.ts";
import { ENGINE_VERSIONS } from "./engine-versions.ts";
import { findCliCandidates, registerFallbackPathDir, unregisterFallbackPathDir } from "./env-path.ts";
import { inspectRuntime, unpackRuntime } from "./managed-runtime-archive.ts";
import {
  downloadRuntime, latestRuntime, releaseVersion, runtimeKinds, supportedRuntime,
  type ReleaseOptions, type RuntimeKind, type RuntimeRelease,
} from "./managed-runtime-release.ts";
import { liveCliCommands } from "./procs.ts";
import { isNewerVersion } from "./update-check.ts";

export type { RuntimeKind };

const state = z.object({version: releaseVersion, digest: z.string().regex(/^[a-f0-9]{64}$/), auto: z.boolean()});
type Active = z.infer<typeof state> & { bin: string };
type RuntimeOptions = ReleaseOptions & {
  base?: string;
  probe?(path: string): Promise<string>;
  external?(kind: RuntimeKind): boolean;
  busy?(kind: RuntimeKind): boolean;
};

async function realDirectory(path: string, create = false) {
  if (create) await mkdir(path, { recursive:true, mode:0o700 });
  if (!(await lstat(path)).isDirectory()) throw new Error("Invalid runtime folder.");
}

const driver = (key: RuntimeKind) => NATIVE_CLIS.find(cli => cli.instanceId === key)!.driverKind;
const clear = (path: string) => rm(path, { recursive: true, force: true }).catch(() => {});

export class ManagedRuntimes {
  private readonly active = new Map<RuntimeKind, Active>();
  private readonly pending = new Map<string, {expires: number; release: RuntimeRelease}>();
  private readonly installing = new Set<RuntimeKind>();
  private readonly options: RuntimeOptions;
  private readonly root: string;
  private readonly windows: boolean;
  constructor(options: RuntimeOptions = {}) {
    this.options = options;
    this.root = join(options.base ?? DATA_DIR, "agent-runtimes");
    this.windows = (options.platform ?? process.platform) === "win32";
  }

  private async directory(kind: RuntimeKind, create = false) {
    const path = join(this.root, kind);
    await realDirectory(this.root, create);
    await realDirectory(path, create);
    return path;
  }

  private use(kind: RuntimeKind, next?: Active) {
    const old = this.active.get(kind);
    if (old) unregisterFallbackPathDir(old.bin);
    if (next) {
      this.active.set(kind, next);
      registerFallbackPathDir(next.bin);
    } else this.active.delete(kind);
  }

  async restore() {
    if (!supportedRuntime(this.options)) return;
    for (const kind of runtimeKinds) {
      try {
        const path = await this.directory(kind);
        const record = join(path, "current.json");
        if (!(await lstat(record)).isFile()) continue;
        const current = state.parse(JSON.parse(await readFile(record, "utf8")));
        const folder = join(path, current.version);
        await realDirectory(folder);
        const info = await inspectRuntime(folder, kind, this.windows);
        if (current.digest === info.digest) this.use(kind, { ...current, bin: dirname(join(folder, info.program)) });
      } catch { continue; }
    }
  }

  private external(kind: RuntimeKind) {
    if (this.options.external) return this.options.external(kind);
    const managed = this.active.get(kind);
    const first = findCliCandidates(kind).find(file => nativeCliInstallationSource(driver(kind), file) === "cli");
    return !!first && dirname(first) !== managed?.bin;
  }

  status(kind: RuntimeKind) {
    const current = this.active.get(kind);
    return {
      supported: supportedRuntime(this.options), external: this.external(kind), version: current?.version,
      busy: this.installing.has(kind), auto: !!current?.auto,
    };
  }

  private occupied(kind: RuntimeKind) {
    if (this.options.busy) return this.options.busy(kind);
    const current = this.active.get(kind);
    return !!current && [...liveCliCommands()].some(args => args.some(arg => arg === kind || dirname(arg) === current.bin));
  }

  private check(kind: RuntimeKind) {
    if (this.external(kind) || this.occupied(kind)) throw new Error("CLI in use or already installed externally.");
  }

  async prepare(kind: RuntimeKind, signal?: AbortSignal) {
    this.check(kind);
    const release = await latestRuntime(kind, this.options, signal);
    const minimum = ENGINE_VERSIONS[driver(kind)]?.minimum;
    if (minimum && isNewerVersion(minimum, release.version)) throw new Error("Unsupported runtime version.");
    const token = randomUUID();
    const now = Date.now();
    for (const [id, item] of this.pending) if (item.expires <= now) this.pending.delete(id);
    if (this.pending.size >= 32) this.pending.delete(this.pending.keys().next().value!);
    this.pending.set(token, { expires: now + 10 * 60_000, release });
    return {token, version:release.version, bytes:release.bytes, host:new URL(release.url).hostname};
  }

  private async probe(path: string) {
    if (this.options.probe) return this.options.probe(path);
    const result = await testCliBinary(path, undefined);
    return result.ok && result.version ? result.version.match(/\b[v]?(\d+\.\d+\.\d+)(?![-\w.])/)?.[1] : undefined;
  }

  async install(kind: RuntimeKind, token: string, signal: AbortSignal = new AbortController().signal) {
    const pending = this.pending.get(token);
    if (!pending || pending.release.kind !== kind || pending.expires <= Date.now()) throw new Error("Review the release first.");
    this.pending.delete(token);
    await this.activate(pending.release, signal);
  }

  private async activate(release: RuntimeRelease, signal: AbortSignal, automatic = false) {
    const {kind, version} = release;
    const previous = this.active.get(kind);
    this.check(kind);
    signal.throwIfAborted();
    if (this.installing.has(kind) || (previous && !isNewerVersion(version, previous.version))) throw new Error("Update unavailable.");
    this.installing.add(kind);
    let scratch: string | undefined;
    try {
      const path = await this.directory(kind, true);
      scratch = await mkdtemp(join(path, ".install-"));
      const archive = join(scratch, "release");
      const build = join(scratch, "build");
      await downloadRuntime(release, archive, this.options, signal);
      const {program, digest} = await unpackRuntime(archive, build, release, this.windows, signal);
      if (await this.probe(join(build, program)) !== version) throw new Error("CLI did not report the requested version.");
      const destination = join(path, version);
      this.check(kind);
      signal.throwIfAborted();
      if (automatic && !previous?.auto) throw new Error("Automatic updates disabled.");
      await rename(build, destination);
      const record = {version, digest, auto:previous?.auto ?? false};
      try {
        writeFileAtomic(join(path, "current.json"), JSON.stringify(record));
      } catch (error) {
        await clear(destination);
        throw error;
      }
      this.use(kind, { ...record, bin: dirname(join(destination, program)) });
      if (previous) await clear(join(path, previous.version));
    } finally {
      if (scratch) await clear(scratch);
      this.installing.delete(kind);
    }
  }

  async remove(kind: RuntimeKind, version: string) {
    if (this.installing.has(kind) || this.occupied(kind) || this.active.get(kind)?.version !== version)
      throw new Error("CLI changed or in use.");
    this.installing.add(kind);
    try {
      const path = await this.directory(kind);
      await unlink(join(path, "current.json"));
      this.use(kind);
      await clear(join(path, version));
    } finally { this.installing.delete(kind); }
  }

  async autoUpdate(version: string, enabled: boolean) {
    const current = this.active.get("codex");
    if (!current || current.version !== version || this.installing.has("codex")) throw new Error("CLI changed.");
    const path = await this.directory("codex");
    if (this.active.get("codex") !== current || this.installing.has("codex")) throw new Error("CLI changed.");
    writeFileAtomic(join(path,"current.json"), JSON.stringify({version, digest: current.digest, auto:enabled}));
    current.auto = enabled;
  }

  codexUpdater(): ManagedRuntime {
    let planned: { current: Active; release: RuntimeRelease } | undefined;
    return {
      folder: join(this.root, "codex"),
      older: async () => {
        planned = undefined;
        const current = this.active.get("codex");
        if (!current?.auto || this.external("codex") || this.installing.has("codex")) return null;
        const release = await latestRuntime("codex", this.options);
        if (!current.auto || this.active.get("codex") !== current || !isNewerVersion(release.version, current.version)) return null;
        planned = { current, release };
        return current.version;
      },
      install: async () => {
        if (!planned?.current.auto || this.active.get("codex") !== planned.current) throw new Error("Automatic updates disabled.");
        const { release } = planned;
        planned = undefined;
        await this.activate(release, new AbortController().signal, true);
        return release.version;
      },
    };
  }
}
