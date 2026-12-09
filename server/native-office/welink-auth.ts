import { stripVTControlCharacters } from "node:util";
import type { NativeOfficeAuth } from "../../shared/native-office.ts";
import { OfficeCommandError, type officeRunner } from "./cli.ts";

interface PlatformAuth { account?: string; state: NativeOfficeAuth["state"] | "refreshable"; remaining?: number }
export interface WelinkBinding { executable: string; account: string }
type Invoke = () => Promise<unknown>;
type ToolHost = (binding: WelinkBinding, tool: string, signal: AbortSignal, invoke: Invoke) => Promise<unknown>;
let toolHost: ToolHost | undefined;

export function registerWelinkToolHost(host: ToolHost): () => void {
  toolHost = host;
  return () => { if (toolHost === host) toolHost = undefined; };
}
export function withWelinkTool(binding: WelinkBinding | undefined, method: string, params: unknown, signal: AbortSignal, invoke: Invoke): Promise<unknown> {
  const name = params && typeof params === "object" && "name" in params ? params.name : undefined;
  return binding && toolHost && method === "tools/call" && (name === "WELINK_READ" || name === "WELINK_WRITE")
    ? toolHost(binding, name, signal, invoke) : invoke();
}

export function parseWelinkAuth(raw: string): PlatformAuth {
  const text = stripVTControlCharacters(raw);
  if (/cannot connect to WeLink PC|未连接 WeLink PC/i.test(text)) return { state: "client-closed" };
  const account = text.match(/^[ \t]*UID:[ \t]*([a-z0-9]+)[ \t]*\r?$/im)?.[1]?.toLowerCase();
  const token = text.match(/^[ \t]*User Token:[ \t]*([^\r\n]+)/im)?.[1];
  const ready = token ? /^valid\b/i.test(token) : /^[ \t]*Status:[ \t]*authenticated\b/im.test(text);
  if (ready) {
    const duration = token?.match(/expires in\s+(?:(\d+)h\s*)?(?:(\d+)m\s*)?(?:(\d+)s)?/i);
    const remaining = duration?.slice(1).some(Boolean) ? (Number(duration[1] || 0) * 3600 + Number(duration[2] || 0) * 60 + Number(duration[3] || 0)) * 1000 : undefined;
    return { account, state: account ? "ready" : "needs-login", remaining };
  }
  if (account && /^[ \t]*Refresh Token:[ \t]*valid\b/im.test(text)) return { account, state: "refreshable" };
  if (/expired|invalid|revoked|not.logged.in|not.authenticated|unauthenticated|未登录|失效|过期|^[ \t]*Status:\s*(?:logged.out|signed.out)/im.test(text)) return { account, state: "needs-login" };
  return { account, state: "unavailable" };
}

function waiting<T>(pending: Promise<T>, signal?: AbortSignal): Promise<T> {
  if (!signal) return pending;
  signal.throwIfAborted();
  return new Promise((resolve, reject) => {
    const abort = () => reject(signal.reason);
    signal.addEventListener("abort", abort, { once: true });
    void pending.then(value => { signal.removeEventListener("abort", abort); if (!signal.aborted) resolve(value); }, error => { signal.removeEventListener("abort", abort); reject(error); });
  });
}

export class WelinkAuth {
  private current: NativeOfficeAuth = { state: "checking" };
  private pending?: Promise<NativeOfficeAuth>;
  private controller?: AbortController;
  private closed = false;
  private phase?: string;
  private retryAt = 0;
  private failures = 0;
  private needsLogin = false;
  private readonly runner: ReturnType<typeof officeRunner>;
  readonly account: string;
  private readonly active: () => boolean;
  private readonly now: () => number;
  recoveries = 0;
  constructor(runner: ReturnType<typeof officeRunner>, account: string, active: () => boolean, now = Date.now) { this.runner = runner; this.account = account; this.active = active; this.now = now; }
  snapshot(): NativeOfficeAuth { return { ...this.current, ...(this.retryAt > this.now() && ["ready", "unavailable"].includes(this.current.state) ? { nextRetryAt: this.retryAt } : {}) }; }
  close() { this.closed = true; this.controller?.abort(); }
  invalidate() { this.controller?.abort(); this.controller = undefined; this.pending = undefined; this.phase = undefined; this.retryAt = 0; this.needsLogin = false; }
  private valid(signal: AbortSignal) {
    signal.throwIfAborted();
    if (this.closed || !this.active()) throw new Error("The WeLink connection changed or authorization is in progress.");
  }
  private async status(signal: AbortSignal): Promise<PlatformAuth> {
    let text: string;
    try { text = await this.runner.run(["auth", "status"], 10_000, signal); }
    catch (error) { this.valid(signal); if (!(error instanceof OfficeCommandError)) throw error; text = error.diagnostic; }
    this.valid(signal);
    const result = parseWelinkAuth(text);
    return result.account && result.account !== this.account ? { state: "account-changed", account: result.account } : result;
  }
  check(force = false, signal?: AbortSignal): Promise<NativeOfficeAuth> {
    signal?.throwIfAborted();
    if (!this.pending && !force && this.current.checkedAt !== undefined && this.now() - this.current.checkedAt < 60_000) return Promise.resolve(this.snapshot());
    if (!this.pending) {
      const controller = this.controller = new AbortController();
      this.pending = this.inspect(controller.signal).finally(() => { if (this.controller === controller) { this.pending = undefined; this.controller = undefined; } });
    }
    return waiting(this.pending, signal);
  }
  async ready(signal: AbortSignal) {
    const result = await this.check(true, signal);
    this.valid(signal);
    if (result.state !== "ready") throw new Error(`WeLink is ${result.state}; check its connection before continuing.`);
  }
  private async inspect(signal: AbortSignal): Promise<NativeOfficeAuth> {
    const previous = this.current.state;
    let attempted = false;
    try {
      this.valid(signal);
      let result = await this.status(signal), renewed = false;
      if (result.state === "ready") this.needsLogin = false;
      if (result.state === "refreshable" && this.needsLogin) result = { ...result, state: "needs-login" };
      const phase = result.state === "refreshable" ? "expired" : result.state === "ready" && result.remaining !== undefined && result.remaining <= 300_000 ? "near-expiry" : undefined;
      if (phase && (phase !== this.phase || this.now() >= this.retryAt)) {
        attempted = true;
        this.phase = phase; this.retryAt = this.now() + 300_000;
        this.current = { ...this.current, state: "renewing", checkedAt: this.now() };
        let failure = ""; const remaining = result.remaining;
        try { await this.runner.run(["im", "query-recent-conversation", "--count", "1"], 30_000, signal); }
        catch (error) { this.valid(signal); if (error instanceof OfficeCommandError) failure = error.diagnostic; }
        this.valid(signal); result = await this.status(signal);
        if (result.state === "ready") { this.failures = 0; renewed = phase === "expired" || remaining !== undefined && result.remaining !== undefined && result.remaining > remaining; }
        else {
          this.retryAt = this.now() + Math.min(30_000 * 2 ** Math.min(this.failures++, 5), 600_000);
          if (result.state === "refreshable") { this.needsLogin = /refresh.token.*(?:invalid|expired|revoked)|not.authenticated|not.logged.in/i.test(failure); result = { ...result, state: this.needsLogin ? "needs-login" : "unavailable" }; }
        }
      }
      this.valid(signal);
      if (result.state === "ready" && (renewed || previous !== "ready" && previous !== "renewing")) this.recoveries++;
      if (result.state === "ready" && (phase === "expired" || result.remaining === undefined || result.remaining > 300_000)) { this.phase = undefined; this.retryAt = 0; }
      this.current = { ...this.current, state: result.state === "refreshable" ? "unavailable" : result.state, checkedAt: this.now(),
        ...(result.state === "ready" ? { lastReadyAt: this.now() } : {}),
        ...(attempted ? { lastRecovery: { at: this.now(), result: result.state === "ready" ? renewed ? "renewed" : "unchanged" : "failed" } } : {}) };
    } catch (error) {
      if (signal.aborted || this.closed || !this.active()) throw error;
      this.current = { ...this.current, state: "unavailable", checkedAt: this.now(), ...(attempted ? { lastRecovery: { at: this.now(), result: "failed" } } : {}) };
    }
    return this.snapshot();
  }
}
