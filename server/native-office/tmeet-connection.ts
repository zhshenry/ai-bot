import qrcode from "qrcode-generator";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { stripVTControlCharacters } from "node:util";
import type { NativeOfficeStatus } from "../../shared/native-office.ts";
import { nativeOfficeApp } from "../../shared/native-office.ts";
import { connectorTransport } from "../connector-packages/download.ts";
import { configuredConnectorSource } from "../connector-packages/source.ts";
import { runAdapter } from "../connector-packages/adapter.ts";
import { parseStoredMcpServer } from "../mcp-registry.ts";
import type { McpConfig } from "../host/mcp-config.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { officeFixture, officeRunner } from "./cli.ts";
import { meetingAccount, validTmeet as valid } from "./tmeet.ts";
import { downloadTmeet, tmeetArchive } from "./tmeet-download.ts";

const active = new Set<string>();

export async function tmeetDependency(dataDir: string) {
  const installed = !!officeFixture() || await valid(join(dataDir, "tools", "tmeet", "tmeet.exe")).catch(() => false);
  const { version, source, bytes } = tmeetArchive;
  return { id: "tmeet" as const, version, source, bytes: installed ? 0 : bytes, installed };
}

export async function installTmeetDependency(dataDir: string, signal: AbortSignal, progress?: (received: number) => void) {
  const dir = join(dataDir, "tools", "tmeet");
  signal.throwIfAborted();
  if (officeFixture()) return join(dir, "tmeet.exe");
  return prepareTmeet(dir, signal, connectorTransport(tmeetArchive.source), progress);
}

export async function prepareTmeet(dir: string, signal: AbortSignal, download = fetch, progress?: (received: number) => void) {
  const file = join(dir, "tmeet.exe");
  signal.throwIfAborted();
  if (await valid(file).catch(() => false)) return file;
  if (active.has(file)) throw new Error("Tencent Meeting download already running");
  active.add(file);
  try {
    await mkdir(dir, { recursive: true });
    const bytes = await downloadTmeet(dir, signal, download, progress);
    signal.throwIfAborted();
    await extractBinary(dir, file, bytes, signal);
    return file;
  } finally {
    active.delete(file);
  }
}

async function extractBinary(dir: string, file: string, bytes: Buffer, signal: AbortSignal) {
  const stage = await mkdtemp(join(dir, "stage-"));
  try {
    const archive = join(stage, "cli.tgz"), name = "tmeet-Windows-x86_64.exe";
    await writeFile(archive, bytes);
    const tar = await import("tar");
    await tar.x({ cwd: stage, file: archive, strip: 2, strict: true }, ["package/dist/" + name]);
    const extracted = join(stage, name);
    if (!await valid(extracted)) throw new Error("Invalid binary");
    signal.throwIfAborted();
    await rename(extracted, file);
  } finally { await rm(stage, { recursive: true, force: true }); }
}

export function authorizationUrl(raw: string) {
  const match = /(authorize url|authorization url|login url|授权链接)[：:][ \t]*(https:\/\/meeting\.tencent\.com\/marketplace\/tencentmeeting-cli-auth\.html\?code=[a-zA-Z0-9%.~_+=-]+)[ \t]*\r?\n/i.exec(stripVTControlCharacters(raw));
  if (!match || match[2]!.length >= 2048) return;
  const label = match[1]!.toLowerCase();
  const recognized = runAdapter("tmeet", "login-label", { label });
  if (recognized === true || (recognized === undefined && label === "authorize url")) return match[2];
}

type Deps = { supported: boolean; dataDir?: string; servers(): Record<string, unknown>; config: Pick<McpConfig, "add" | "remove"> };
export class TencentMeeting {
  private readonly deps: Deps;
  private readonly file: string;
  private auth?: NativeOfficeStatus["auth"];
  private pending?: { id: string; controller: AbortController; url?: string; qr?: string };
  private failure?: NativeOfficeStatus["problem"];
  private checking?: Promise<void>;
  private saving = false;
  constructor(deps: Deps) {
    this.deps = deps;
    this.file = join(deps.dataDir ?? "", "tools", "tmeet", "tmeet.exe");
  }
  private saved() {
    const raw = this.deps.servers().tmeet as { args?: string[]; enabled?: boolean } | undefined;
    return raw && nativeOfficeApp(raw) === "tmeet" && raw.args?.[2] === this.file ? raw : undefined;
  }
  status(): NativeOfficeStatus {
    const saved = this.saved(), login = this.pending;
    return { id: "tmeet", supported: this.deps.supported && !!this.deps.dataDir, executable: this.file,
      available: !!saved, configured: !!saved, connected: !!saved?.enabled && this.auth?.state === "ready",
      account: saved?.args?.[3], auth: saved ? this.auth ?? { state: "checking" } : undefined, problem: this.failure,
      login: login ? { id: login.id, state: "waiting", url: login.url, qr: login.qr } : undefined };
  }
  private async account(signal?: AbortSignal) {
    if (!officeFixture() && !await valid(this.file)) throw new Error("Invalid component");
    return meetingAccount(await officeRunner("tmeet", this.file).run(["auth", "status"], 6000, signal));
  }
  check() {
    const saved = this.saved();
    if (!saved || this.pending || this.checking || !this.status().supported || Date.now() - (this.auth?.checkedAt ?? 0) < 30000) return;
    this.checking = this.account().then(account => {
      if (saved === this.saved() && !this.pending) this.auth = { state: !saved.enabled ? "unavailable" : !account ? "needs-login" : account !== saved.args?.[3] ? "account-changed" : "ready", checkedAt: Date.now() };
    }).catch(() => { if (saved === this.saved() && !this.pending) this.auth = { state: "unavailable", checkedAt: Date.now() }; })
      .finally(() => { this.checking = undefined; });
  }
  connect() {
    if (!this.status().supported || this.saving || this.deps.servers().tmeet && !this.saved()) throw new Error("Connection unavailable");
    if (this.pending) return;
    const controller = new AbortController(), id = randomUUID();
    this.pending = { controller, id };
    this.failure = undefined;
    void this.authorize(controller.signal).catch(() => {
      if (this.pending?.id === id) this.failure = "unavailable";
    }).finally(() => { if (this.pending?.id === id) this.pending = undefined; });
  }
  private async authorize(signal: AbortSignal) {
    if (!officeFixture() && !configuredConnectorSource()) {
      await installTmeetDependency(this.deps.dataDir!, signal);
    }
    let account = await this.account(signal);
    if (!account) {
      let output = "";
      await officeRunner("tmeet", this.file).login(chunk => {
        if (this.pending?.controller.signal !== signal || this.pending.url) return;
        output = (output + chunk).slice(-4096);
        try { this.pending.url = authorizationUrl(output); }
        catch {
          this.failure = "unavailable";
          this.pending.controller.abort();
          return;
        }
        if (this.pending.url && this.pending.url.length < 1024) {
          const qr = qrcode(0, "M");
          qr.addData(this.pending.url);
          qr.make();
          this.pending.qr = qr.createDataURL(4, 16);
        }
      }, signal);
      account = await this.account(signal);
    }
    signal.throwIfAborted();
    if (!account) throw new Error("Login required");
    const saved = this.saved();
    if (saved) {
      this.auth = { state: saved.args?.[3] === account && saved.enabled ? "ready" : "account-changed", checkedAt: Date.now() };
      return;
    }
    const fixture = officeFixture();
    const result = parseStoredMcpServer("tmeet", { command: process.execPath, enabled: true, env: {},
      args: [SPAWNED_PROXIES.nativeOffice, "tmeet", this.file, account, ...(fixture ? [fixture] : [])] });
    if (!result.ok || this.deps.servers().tmeet) throw new Error("Connection conflict");
    this.saving = true;
    try {
      if (!("body" in this.deps.config.add("tmeet", result.server))) throw new Error("Save failed");
      this.auth = { state: "ready", checkedAt: Date.now() };
    } finally { this.saving = false; }
  }
  cancel(id?: string) {
    if (this.pending && (!id || this.pending.id === id)) {
      this.pending.controller.abort();
      this.pending = undefined;
    }
  }
  async disconnect() {
    if (this.saving) throw new Error("Connection busy");
    this.cancel();
    if (!this.saved()) return;
    this.saving = true;
    try {
      if (!("body" in this.deps.config.remove("tmeet"))) throw new Error("Remove failed");
      this.auth = undefined;
      this.failure = undefined;
      if (!officeFixture() && await valid(this.file)) await officeRunner("tmeet", this.file).run(["auth", "logout"], 6000);
    } finally { this.saving = false; }
  }
}
