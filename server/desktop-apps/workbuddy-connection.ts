import { createHash, randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { hostname } from "node:os";
import { join } from "node:path";
import { z } from "zod";
import { isWorkBuddyServer, WORKBUDDY_SERVER, type WorkBuddyCheckin, type WorkBuddyStatus } from "../../shared/workbuddy.ts";
import { CheckinLedger } from "../app-checkin/ledger.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { McpConfig } from "../host/mcp-config.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { mcpServerServes } from "../mcp-registry.ts";
import type { VaultStore } from "../vault-store.ts";
import type { RoutineAppAction } from "../../shared/routine-app-action.ts";
import { WorkBuddyApi, WorkBuddyError, workBuddyCredential, type WorkBuddyCredential } from "./workbuddy-api.ts";

const bindingSchema = z.object({ version: z.literal(1), host: z.string(), revision: z.string().uuid(), authorizationRevision: z.string().uuid().optional(), credential: z.string().uuid(), account: z.object({ id: z.string().min(1), name: z.string() }) }).strict();
type Binding = z.infer<typeof bindingSchema>;
const SCOPE = { kind: "mcp" as const, owner: WORKBUDDY_SERVER, target: "workbuddy:native-checkin", field: "native-checkin" };
export interface WorkBuddyConnectionDeps {
  supported: boolean;
  dataDir: string;
  vault: Pick<VaultStore, "credential" | "saveCredential" | "forgetCredentials">;
  server(): unknown;
  config: Pick<McpConfig, "add" | "replace" | "remove">;
  api?: WorkBuddyApi;
  host?: string;
}
export class WorkBuddyConnection {
  private readonly deps: WorkBuddyConnectionDeps;
  private readonly api: WorkBuddyApi;
  private readonly file: string;
  private readonly host: string;
  private readonly ledger: CheckinLedger;
  private readonly lifetime = new AbortController();
  private login?: { id: string; state: "waiting" | "failed"; url?: string; abort: AbortController };
  private last?: { revision: string; value: WorkBuddyStatus; at: number };
  private refresh?: Promise<WorkBuddyCredential>;
  private readonly cancelled = new Set<string>();
  constructor(deps: WorkBuddyConnectionDeps) {
    this.deps = deps;
    this.api = deps.api ?? new WorkBuddyApi(); this.file = join(deps.dataDir, "workbuddy.json");
    this.host = deps.host ?? createHash("sha256").update(`${process.platform}:${hostname()}`).digest("hex");
    this.ledger = new CheckinLedger(join(deps.dataDir, "app-checkin", "workbuddy.json"));
  }
  private binding(): Binding | undefined {
    try { return existsSync(this.file) ? bindingSchema.parse(JSON.parse(readFileSync(this.file, "utf8"))) : undefined; }
    catch { throw new WorkBuddyError("storage"); }
  }
  private assert(binding: Binding): void {
    const current = this.binding(), server = this.deps.server();
    if (!this.deps.supported || this.lifetime.signal.aborted || current?.revision !== binding.revision || current.host !== this.host || !isWorkBuddyServer(server as object)
      || (server as { enabled?: boolean }).enabled !== true || (server as { args: string[] }).args[2] !== binding.revision) throw new WorkBuddyError("changed");
  }
  private credential(binding: Binding): WorkBuddyCredential {
    const saved = this.deps.vault.credential(binding.credential);
    if (!saved || saved.kind !== SCOPE.kind || saved.owner !== SCOPE.owner || saved.target !== SCOPE.target || saved.field !== SCOPE.field) throw new WorkBuddyError("auth");
    try { return workBuddyCredential.parse(JSON.parse(saved.value)); } catch { throw new WorkBuddyError("auth"); }
  }
  private saveCredential(value: WorkBuddyCredential): string {
    return this.deps.vault.saveCredential(SCOPE, JSON.stringify(value), [value.accessToken, value.refreshToken].filter(Boolean), true);
  }
  private renew(binding: Binding, current: WorkBuddyCredential, signal: AbortSignal): Promise<WorkBuddyCredential> {
    if (this.refresh) return this.refresh;
    const operation = (async () => {
      const next = await this.api.refresh(current, signal), account = await this.api.account(next, signal);
      this.assert(binding); if (account.id !== binding.account.id) throw new WorkBuddyError("account");
      if (this.saveCredential(next) !== binding.credential) throw new WorkBuddyError("storage"); return next;
    })();
    this.refresh = operation;
    void operation.finally(() => { if (this.refresh === operation) this.refresh = undefined; }).catch(() => {});
    return operation;
  }
  private async read(binding: Binding, signal: AbortSignal): Promise<{ credential: WorkBuddyCredential; value: WorkBuddyCheckin }> {
    this.assert(binding); let auth = this.credential(binding);
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const account = await this.api.account(auth, signal); this.assert(binding);
        if (account.id !== binding.account.id) throw new WorkBuddyError("account");
        const value = await this.api.status(auth, account.id, signal); this.assert(binding);
        return { credential: auth, value };
      } catch (error) {
        if (attempt || !(error instanceof WorkBuddyError) || error.problem !== "auth") throw error;
        auth = await this.renew(binding, auth, signal);
      }
    }
    throw new WorkBuddyError("auth");
  }
  async status(fresh = false): Promise<WorkBuddyStatus> {
    let binding: Binding | undefined;
    const empty: WorkBuddyStatus = { supported: this.deps.supported, configured: false, connected: false, auth: "needs-login" };
    try {
      binding = this.binding();
      if (binding) {
        empty.configured = true; empty.account = binding.account;
        this.assert(binding);
        if (!fresh && this.last?.revision === binding.revision && Date.now() - this.last.at < 60_000) return this.withLogin(this.last.value);
        const result = await this.read(binding, this.lifetime.signal), value: WorkBuddyStatus = { ...empty, connected: true, auth: "ready", checkin: this.ledger.inspect(result.value) };
        this.last = { revision: binding.revision, at: Date.now(), value }; return this.withLogin(value);
      }
    } catch (error) {
      const problem = error instanceof WorkBuddyError ? error.problem : "protocol";
      return this.withLogin({ ...empty, auth: problem === "auth" ? "needs-login" : problem === "account" ? "account-changed" : "unavailable", problem });
    }
    return this.withLogin(empty);
  }
  private withLogin(value: WorkBuddyStatus): WorkBuddyStatus {
    const login = this.login; return { ...value, ...(login ? { login: { id: login.id, state: login.state, ...(login.url ? { url: login.url } : {}) }, ...(this.loginProblem ? { problem: this.loginProblem } : {}) } : {}) };
  }
  async authorize(id: string): Promise<WorkBuddyStatus> {
    if (!this.deps.supported) throw new WorkBuddyError("blocked");
    if (this.cancelled.has(id)) throw new WorkBuddyError("changed");
    const server = this.deps.server() as { bot?: string } | undefined; if (server && !isWorkBuddyServer(server as object)) throw new WorkBuddyError("busy");
    this.cancel(); const login: NonNullable<WorkBuddyConnection["login"]> = this.login = { id, state: "waiting", abort: new AbortController() };
    const signal = AbortSignal.any([login.abort.signal, this.lifetime.signal]);
    try {
      const expected = this.binding(), auth = await this.api.begin(signal); signal.throwIfAborted(); login.url = auth.url;
      void this.api.login(auth.state, signal).then(async result => {
        signal.throwIfAborted(); if (this.login !== login) throw new WorkBuddyError("changed");
        if (this.deps.server() !== server) throw new WorkBuddyError("changed");
        if (expected && result.account.id !== expected.account.id) throw new WorkBuddyError("account");
        if (expected && this.binding()?.revision !== expected.revision) throw new WorkBuddyError("changed");
        const revision = randomUUID(), spec = { command: process.execPath, args: [SPAWNED_PROXIES.harnessMcp, "workbuddy", revision], env: {}, enabled: true, ...(server?.bot ? { bot: server.bot } : {}) };
        const binding: Binding = { version: 1, revision, authorizationRevision: expected?.account.id === result.account.id && expected.host === this.host ? expected.authorizationRevision ?? expected.revision : revision, host: this.host, account: result.account, credential: this.saveCredential(result.credential) };
        mkdirSync(this.deps.dataDir, { recursive: true }); writeFileAtomic(this.file, JSON.stringify(binding, null, 2));
        try {
          const config = this.deps.server() ? this.deps.config.replace(WORKBUDDY_SERVER, spec) : this.deps.config.add(WORKBUDDY_SERVER, spec);
          if (!("body" in config)) throw new WorkBuddyError("busy");
        } catch (error) {
          if (expected) writeFileAtomic(this.file, JSON.stringify(expected, null, 2));
          else { unlinkSync(this.file); this.deps.vault.forgetCredentials(SCOPE.kind, SCOPE.owner, SCOPE.field); }
          throw error;
        }
        this.last = undefined; this.login = undefined; await this.status(true);
      }).catch(error => { if (this.login === login && !signal.aborted) { login.state = "failed"; login.url = undefined; this.last = undefined; this.loginProblem = error instanceof WorkBuddyError ? error.problem : "protocol"; } });
      const value: WorkBuddyStatus = expected ? { supported: true, configured: true, connected: false, auth: "needs-login", account: expected.account } : { supported: true, configured: false, connected: false, auth: "needs-login" };
      return this.withLogin(value);
    } catch (error) { if (this.login === login) { this.login = undefined; login.abort.abort(); } throw error; }
  }
  private loginProblem?: WorkBuddyStatus["problem"];
  cancel(id?: string): void {
    if (id) { this.cancelled.add(id); if (this.cancelled.size > 128) this.cancelled.delete(this.cancelled.values().next().value!); }
    if (!id || this.login?.id === id) { this.login?.abort.abort(); this.login = undefined; this.loginProblem = undefined; }
  }
  async disconnect(): Promise<WorkBuddyStatus> {
    this.cancel(); const server = this.deps.server();
    if (server) { if (!isWorkBuddyServer(server as object)) throw new WorkBuddyError("busy"); const result = this.deps.config.remove(WORKBUDDY_SERVER); if (!("body" in result)) throw new WorkBuddyError("busy"); }
    this.deps.vault.forgetCredentials(SCOPE.kind, SCOPE.owner, SCOPE.field);
    if (existsSync(this.file)) unlinkSync(this.file);
    this.last = undefined; return this.status();
  }
  async checkin(expectedPeriod: string | undefined, signal: AbortSignal, assertAllowed: () => void): Promise<WorkBuddyCheckin> {
    const binding = this.binding(); if (!binding) throw new WorkBuddyError("auth");
    const combined = AbortSignal.any([signal, this.lifetime.signal]);
    const execute = async () => {
      assertAllowed(); const initial = await this.read(binding, combined); assertAllowed();
      if (expectedPeriod === undefined) return this.ledger.inspect(initial.value);
      if (initial.value.period !== expectedPeriod) throw new WorkBuddyError("changed");
      return this.ledger.claim(initial.value, combined, () => { this.assert(binding); assertAllowed(); if (this.login?.state === "waiting") throw new WorkBuddyError("busy"); this.api.assertPeriod(binding.account.id, expectedPeriod); },
        () => this.api.claim(initial.credential, binding.account.id, combined), async () => { const next = await this.read(binding, combined); assertAllowed(); return next.value; });
    };
    try { const result = expectedPeriod === undefined ? await execute() : await this.ledger.run(binding.account.id, combined, execute); this.last = undefined; return result; }
    finally { this.last = undefined; }
  }
  account(): string | undefined {
    const saved = this.binding();
    if (saved) this.assert(saved);
    return saved?.account.id;
  }
  revision(): string | undefined { try { const binding = this.binding(); if (binding) { this.assert(binding); this.credential(binding); return binding.revision; } } catch { return; } }
  serves(botId: string): boolean {
    const server = this.deps.server();
    return !!server && typeof server === "object" && mcpServerServes(server as { bot?: string }, botId);
  }
  actionTarget(): RoutineAppAction {
    const binding = this.binding();
    if (!binding) throw new WorkBuddyError("auth");
    this.assert(binding); this.credential(binding);
    return { kind: "app-checkin", connectionId: "workbuddy-desktop", accountRef: createHash("sha256").update(binding.account.id).digest("hex"), accountName: binding.account.name.slice(0, 128) || "WorkBuddy", connectionRevision: binding.authorizationRevision ?? binding.revision, hostRef: this.host };
  }
  close(): void { this.cancel(); this.lifetime.abort(); }
}
