import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";
import type { DesktopPeerId } from "../../shared/desktop-peer.ts";
import type { WorkBuddyStatus } from "../../shared/workbuddy.ts";
import { CheckinLedger } from "../app-checkin/ledger.ts";
import { writeFileAtomic } from "../atomic.ts";
import type { VaultStore } from "../vault-store.ts";
import { PeerCheckinApi } from "./peer-checkin-api.ts";
import { peerCheckinCredential, type PeerCheckinCredential, type PeerCheckinLogin } from "./peer-checkin-auth.ts";
import { WorkBuddyError } from "./workbuddy-api.ts";

const bindingSchema = z.object({ revision: z.string().uuid(), authorizationRevision: z.string().uuid().optional(), credential: z.string().uuid(), account: z.object({ id: z.string().min(1), name: z.string() }).strict() }).strict();
type Binding = z.infer<typeof bindingSchema>;
export class PeerCheckinConnection {
  private readonly file: string;
  private readonly scope;
  private readonly ledger: CheckinLedger;
  private readonly lifetime = new AbortController();
  private pending?: { id: string; state: "waiting" | "failed"; url?: string; abort: AbortController; flow?: PeerCheckinLogin };
  private problem?: WorkBuddyStatus["problem"];
  private last?: { at: number; checkin: NonNullable<WorkBuddyStatus["checkin"]> };
  private renewing?: Promise<PeerCheckinCredential>;
  private readonly cancelled = new Set<string>();
  private readonly deps: { id: DesktopPeerId; dataDir: string; vault: Pick<VaultStore, "credential" | "saveCredential" | "forgetCredentials">; api: PeerCheckinApi; register(account: string, onDemand: boolean): void; assert(account: string): void };
  constructor(deps: PeerCheckinConnection["deps"]) {
    this.deps = deps;
    this.file = join(deps.dataDir, "app-checkin", `${deps.id}-connection.json`);
    this.scope = { kind: "mcp" as const, owner: deps.id, target: `${deps.id}:native-checkin`, field: "native-checkin" };
    this.ledger = new CheckinLedger(join(deps.dataDir, `${deps.id}-checkin.json`), deps.id);
  }
  private binding(): Binding | undefined {
    try { return existsSync(this.file) ? bindingSchema.parse(JSON.parse(readFileSync(this.file, "utf8"))) : undefined; }
    catch { throw new WorkBuddyError("storage"); }
  }
  private auth(binding: Binding): PeerCheckinCredential {
    const credential = this.deps.vault.credential(binding.credential);
    if (!credential || credential.kind !== this.scope.kind || credential.owner !== this.scope.owner || credential.target !== this.scope.target || credential.field !== this.scope.field) throw new WorkBuddyError("auth");
    try { return peerCheckinCredential.parse(JSON.parse(credential.value)); } catch { throw new WorkBuddyError("auth"); }
  }
  private save(auth: PeerCheckinCredential): string {
    return this.deps.vault.saveCredential(this.scope, JSON.stringify(auth), [auth.accessToken, auth.refreshToken, auth.keys?.privateKey, auth.native?.machineToken, auth.native?.machineCode].filter((value): value is string => !!value), true);
  }
  private assert(binding: Binding): void {
    this.lifetime.signal.throwIfAborted();
    if (this.binding()?.revision !== binding.revision) throw new WorkBuddyError("changed");
    this.deps.assert(binding.account.id);
  }
  current(): WorkBuddyStatus {
    let saved: Binding | undefined;
    try {
      saved = this.binding();
      if (saved) { this.assert(saved); this.auth(saved); }
      return { supported: true, configured: !!saved, connected: !!saved && !this.problem && !!this.last,
        auth: this.problem === "auth" ? "needs-login" : this.problem === "account" ? "account-changed" : saved && !this.problem && this.last ? "ready" : "unavailable",
        ...(saved ? { account: saved.account } : {}), ...(this.last ? { checkin: this.last.checkin } : {}), ...(this.problem ? { problem: this.problem } : {}),
        ...(this.pending ? { login: { id: this.pending.id, state: this.pending.state, url: this.pending.url } } : {}) };
    } catch (error) { return { supported: true, configured: !!saved || existsSync(this.file), connected: false, auth: "unavailable", account: saved?.account, problem: error instanceof WorkBuddyError ? error.problem : "protocol" }; }
  }
  configured(): boolean { return existsSync(this.file); }
  authorizationRevision(legacy: string): string {
    const saved = this.binding();
    if (!saved) throw new WorkBuddyError("auth");
    this.assert(saved); this.auth(saved);
    return saved.authorizationRevision ?? legacy;
  }
  async status(fresh = false): Promise<WorkBuddyStatus> {
    try { if (this.binding() && !this.pending && (fresh || !this.last || Date.now() - this.last.at > 30000)) { await this.checkin(undefined, this.lifetime.signal, () => {}); this.problem = undefined; } }
    catch (error) { this.problem = error instanceof WorkBuddyError ? error.problem : "protocol"; }
    return this.current();
  }
  async start(id: string, onDemand = false): Promise<WorkBuddyStatus> {
    if (this.cancelled.has(id)) throw new WorkBuddyError("changed");
    if (this.pending?.state === "waiting") { if (this.pending.id === id) return this.current(); throw new WorkBuddyError("busy"); }
    this.cancel();
    const pending = { id, state: "waiting" as "waiting" | "failed", abort: new AbortController(), url: undefined as string | undefined, flow: undefined as PeerCheckinLogin | undefined };
    this.pending = pending; this.problem = undefined;
    const signal = AbortSignal.any([pending.abort.signal, this.lifetime.signal, AbortSignal.timeout(300000)]);
    try {
      const flow = await this.deps.api.begin(signal); pending.flow = flow;
      signal.throwIfAborted(); if (this.pending !== pending) throw new WorkBuddyError("changed"); pending.url = flow.url;
      void (async () => {
        let auth = await flow.complete(), account = await this.deps.api.account(auth, signal);
        const previous = this.binding(); if (previous && previous.account.id !== account.id) throw new WorkBuddyError("account");
        auth = await this.deps.api.prepare(auth, account.id, signal);
        signal.throwIfAborted(); if (this.pending !== pending) throw new WorkBuddyError("changed");
        this.deps.api.assertDevice(auth); this.deps.register(account.id, onDemand);
        const credential = this.save(auth); mkdirSync(join(this.deps.dataDir, "app-checkin"), { recursive: true });
        const authorizationRevision = previous ? previous.authorizationRevision : randomUUID();
        writeFileAtomic(this.file, JSON.stringify({ revision: randomUUID(), authorizationRevision, credential, account }));
        this.pending = undefined; this.last = undefined; await this.status(true);
      })().catch(error => {
        if (this.pending !== pending) return;
        this.problem = error instanceof WorkBuddyError ? error.problem : "protocol"; pending.state = "failed"; pending.url = undefined;
      }).finally(() => flow.close());
      return this.current();
    } catch (error) {
      pending.flow?.close();
      if (this.pending === pending) {
        pending.state = "failed"; pending.url = undefined;
        this.problem = error instanceof WorkBuddyError ? error.problem : "protocol";
        if (this.problem === "device") return this.current();
      }
      throw error;
    }
  }
  cancel(id?: string): void {
    if (id) { this.cancelled.add(id); if (this.cancelled.size > 128) this.cancelled.delete(this.cancelled.values().next().value!); }
    if (id && this.pending?.id !== id) return;
    const pending = this.pending; this.pending = undefined; pending?.abort.abort(); pending?.flow?.close();
  }
  disconnect(): void { this.cancel(); this.deps.vault.forgetCredentials(this.scope.kind, this.scope.owner, this.scope.field); if (existsSync(this.file)) unlinkSync(this.file); this.last = undefined; this.problem = undefined; }
  private renew(saved: Binding, auth: PeerCheckinCredential): Promise<PeerCheckinCredential> {
    this.assert(saved); const current = this.auth(saved); if (current.accessToken !== auth.accessToken) return Promise.resolve(current);
    if (this.renewing) return this.renewing;
    const operation = (async () => {
      const next = await this.deps.api.refresh(auth, this.lifetime.signal); this.assert(saved);
      if (this.save(next) !== saved.credential) throw new WorkBuddyError("storage");
      const account = await this.deps.api.account(next, this.lifetime.signal); this.assert(saved);
      if (account.id !== saved.account.id) throw new WorkBuddyError("account");
      return next;
    })();
    this.renewing = operation; void operation.finally(() => { if (this.renewing === operation) this.renewing = undefined; }).catch(() => {}); return operation;
  }
  async checkin(period: string | undefined, signal: AbortSignal, allowed: () => void) {
    const saved = this.binding(); if (!saved) throw new WorkBuddyError("auth");
    const combined = AbortSignal.any([signal, this.lifetime.signal]);
    const assert = () => { combined.throwIfAborted(); allowed(); this.assert(saved); if (this.pending?.state === "waiting") throw new WorkBuddyError("busy"); };
    const read = async () => {
      assert(); let auth = this.auth(saved);
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          assert(); const account = await this.deps.api.account(auth, combined); assert(); if (account.id !== saved.account.id) throw new WorkBuddyError("account");
          const status = await this.deps.api.status(auth, account.id, combined); assert(); this.problem = undefined; this.last = { at: Date.now(), checkin: status.value };
          return { auth, status };
        } catch (error) { if (attempt || !(error instanceof WorkBuddyError) || error.problem !== "auth") throw error; auth = await this.renew(saved, auth); }
      }
      throw new WorkBuddyError("auth");
    };
    try { const result = await this.ledger.run(saved.account.id, combined, async () => {
      const initial = await read(); assert();
      if (period === undefined) return this.ledger.inspect(initial.status.value);
      this.deps.api.assertPeriod(initial.status, period);
      return this.ledger.claim(initial.status.value, combined, assert, () => this.deps.api.claim(initial.auth, initial.status, combined), async () => (await read()).status.value);
    }); this.last = { at: Date.now(), checkin: result }; return result; }
    catch (error) { if (error instanceof WorkBuddyError) this.problem = error.problem; throw error; }
  }
  close(): void { this.cancel(); this.lifetime.abort(); }
}
