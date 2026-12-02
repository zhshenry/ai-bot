import { randomUUID } from "node:crypto";
import { stripVTControlCharacters } from "node:util";
import type { NativeOfficeApp, NativeOfficeStatus } from "../../shared/native-office.ts";
import { nativeOfficeApp } from "../../shared/native-office.ts";
import { parseStoredMcpServer } from "../mcp-registry.ts";
import type { McpConfig } from "../host/mcp-config.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { weclawAccount } from "./meeting-content.ts";
import { officeExecutable, officeFixture, officeRunner, welinkAccount } from "./cli.ts";

export class NativeOfficeConnections {
  private login?: { id: string; state: "waiting" | "confirmed" | "failed"; qr?: string; abort: AbortController };
  private busy = new Set<NativeOfficeApp>();
  private readonly deps: { supported: boolean; servers(): Record<string, unknown>; config: Pick<McpConfig, "add" | "remove"> };
  constructor(deps: NativeOfficeConnections["deps"]) { this.deps = deps; }
  private saved(id: NativeOfficeApp) {
    const server = this.deps.servers()[id] as { command?: string; args?: string[]; enabled?: boolean } | undefined;
    return server && nativeOfficeApp(server) === id ? server : undefined;
  }
  status(id: NativeOfficeApp): NativeOfficeStatus {
    const saved = this.saved(id), executable = this.deps.supported ? officeExecutable(id) : "";
    return { id, supported: this.deps.supported, available: Boolean(executable), executable: saved?.args?.[2] || executable, connected: saved?.enabled === true,
      ...(saved?.args?.[3] ? { account: saved.args[3] } : {}), ...(id === "welink" && this.login ? { login: { id: this.login.id, state: this.login.state, ...(this.login.qr ? { qr: this.login.qr } : {}) } } : {}) };
  }
  cancel(id?: string) { if (id && id !== this.login?.id) return; this.login?.abort.abort(); this.login = undefined; }
  async disconnect(id: NativeOfficeApp) {
    if (this.busy.has(id)) throw new Error("Office connection is busy");
    if (id === "welink") this.cancel();
    if (!this.saved(id)) return;
    const result = await this.deps.config.remove(id); if (!("body" in result)) throw new Error(result.error);
  }
  async connect(id: NativeOfficeApp, specified?: string, signal?: AbortSignal, allowLogin = true): Promise<NativeOfficeStatus> {
    if (!this.deps.supported) throw new Error("Office connections require a personal Windows host");
    if (this.busy.has(id)) throw new Error("Office connection is busy");
    if (this.deps.servers()[id]) throw new Error("Disconnect or rename the existing server first");
    const executable = officeExecutable(id, specified); if (!executable) return { ...this.status(id), problem: "missing" };
    const runner = officeRunner(id, executable); this.busy.add(id);
    try {
      let account = "";
      try { account = id === "welink" ? welinkAccount(await runner.run(["auth", "status"], 10_000, signal)) : weclawAccount(await runner.run(["whoami"], 5000, signal)); } catch { signal?.throwIfAborted(); }
      if (signal?.aborted) throw new Error("Connection cancelled");
      if (!account) {
        if (id === "welink" && allowLogin) this.startLogin(executable);
        return { ...this.status(id), available: true, executable, problem: "needs-login" };
      }
      if (!/^[a-z0-9._-]{1,128}$/i.test(account)) throw new Error("Invalid office account");
      const server = { command: process.execPath, args: [SPAWNED_PROXIES.nativeOffice, id, executable, account.toLowerCase(), ...(officeFixture() ? [officeFixture()!] : [])], env: {}, enabled: true };
      const parsed = parseStoredMcpServer(id, server); if (!parsed.ok) throw new Error("Invalid office MCP configuration");
      const result = await this.deps.config.add(id, parsed.server);
      if (!("body" in result)) throw new Error(result.error);
      return this.status(id);
    } finally { this.busy.delete(id); }
  }
  private startLogin(executable: string) {
    this.cancel(); const login = this.login = { id: randomUUID(), state: "waiting" as "waiting" | "confirmed" | "failed", abort: new AbortController(), qr: undefined as string | undefined };
    let output = "";
    void officeRunner("welink", executable).login(chunk => {
      output = (output + stripVTControlCharacters(chunk)).slice(-16_000);
      const qr = output.match(/\+-{4,}\+\s*\r?\n[\s\S]*?\r?\n\+-{4,}\+/)?.[0];
      if (qr && qr.length <= 12_000) login.qr = qr;
    }, login.abort.signal).then(async () => {
      if (login.abort.signal.aborted) return;
      const connected = await this.connect("welink", executable, login.abort.signal, false);
      if (!connected.connected) throw new Error("WeLink authorization incomplete");
      login.state = "confirmed"; login.qr = undefined;
    }).catch(() => { if (!login.abort.signal.aborted) { login.state = "failed"; login.qr = undefined; } });
  }
}
