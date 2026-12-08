import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { z } from "zod";
import type { WorkBuddyCheckin, WorkBuddyProblem } from "../../shared/workbuddy.ts";

export const WORKBUDDY_ORIGIN = "https://www.workbuddy.cn";
const HOSTS = new Set(["www.workbuddy.cn", "www.codebuddy.cn", "copilot.tencent.com"]);
const object = (value: unknown): Record<string, unknown> => value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const text = (value: unknown): string => typeof value === "string" ? value : "";
export const workBuddyCredential = z.object({ accessToken: z.string().min(1).max(32768), refreshToken: z.string().max(32768), expiresAt: z.number().finite(), domain: z.enum(["www.workbuddy.cn", "www.codebuddy.cn", "copilot.tencent.com"]) }).strict();
export type WorkBuddyCredential = z.infer<typeof workBuddyCredential>;
export class WorkBuddyError extends Error {
  readonly problem: WorkBuddyProblem;
  constructor(problem: WorkBuddyProblem) { super(`WorkBuddy ${problem}; check the connection and operation result.`); this.problem = problem; }
}
export interface WorkBuddyReply { status: number; body: Record<string, unknown>; date: string | null }
export type WorkBuddyRequest = (path: string, method: "GET" | "POST", signal: AbortSignal, credential?: WorkBuddyCredential, account?: string) => Promise<WorkBuddyReply>;

export function workBuddyRequest(origin = WORKBUDDY_ORIGIN): WorkBuddyRequest {
  if (origin !== WORKBUDDY_ORIGIN && !/^http:\/\/127\.0\.0\.1:[1-9]\d{0,4}$/.test(origin)) throw new WorkBuddyError("protocol");
  return async (path, method, signal, credential, account) => {
    try {
      const response = await fetch(new URL(path, origin), { method, redirect: "error", signal: AbortSignal.any([signal, AbortSignal.timeout(8_000)]),
        headers: { accept: "application/json", "content-type": "application/json", "X-Domain": credential?.domain ?? "www.workbuddy.cn", "X-Request-ID": randomUUID(),
          ...(path === "/v2/plugin/auth/token/refresh" && credential ? { "X-Refresh-Token": credential.refreshToken, "X-Auth-Refresh-Source": "plugin" } : {}),
          ...(credential ? { authorization: `Bearer ${credential.accessToken}` } : { "X-No-Authorization": "true" }),
          ...(account ? { "X-User-Id": encodeURIComponent(account) } : { "X-No-User-Id": "true", "X-No-Enterprise-Id": "true", "X-No-Department-Info": "true", "X-No-Tenant-Id": "true" }) },
        ...(method === "POST" ? { body: "{}" } : {}),
      });
      const raw = await response.text(); if (Buffer.byteLength(raw) > 512 * 1024) throw new WorkBuddyError("protocol");
      return { status: response.status, body: object(JSON.parse(raw)), date: response.headers.get("date") };
    } catch (error) { if (error instanceof WorkBuddyError) throw error; if (signal.aborted) throw signal.reason; throw new WorkBuddyError("network"); }
  };
}
function data(reply: WorkBuddyReply): Record<string, unknown> {
  if (reply.status === 401) throw new WorkBuddyError("auth");
  const code = reply.body.code;
  if (reply.status === 403 || code === 9095 || code === 11140) throw new WorkBuddyError("blocked");
  if (reply.status < 200 || reply.status >= 300 || code !== 0) throw new WorkBuddyError("protocol");
  return object(reply.body.data);
}
function credential(value: Record<string, unknown>, now: number): WorkBuddyCredential {
  if (value.domain !== undefined && value.domain !== "" && !HOSTS.has(text(value.domain))) throw new WorkBuddyError("protocol");
  return workBuddyCredential.parse({ accessToken: value.accessToken, refreshToken: value.refreshToken ?? "", domain: HOSTS.has(text(value.domain)) ? value.domain : "www.workbuddy.cn",
    expiresAt: typeof value.expiresAt === "number" ? value.expiresAt : typeof value.expiresIn === "number" ? now + value.expiresIn * 1000 : 0 });
}
export class WorkBuddyApi {
  private readonly periods = new Map<string, { period: string; seen: number; serverTime: number }>();
  readonly request: WorkBuddyRequest;
  private readonly now: () => number;
  private readonly wait: (signal: AbortSignal) => Promise<unknown>;
  private readonly origin: string;
  constructor(request: WorkBuddyRequest = workBuddyRequest(), now: () => number = Date.now, wait = (signal: AbortSignal) => delay(1000, undefined, { signal }), origin = WORKBUDDY_ORIGIN) { this.request = request; this.now = now; this.wait = wait; this.origin = origin; }
  async begin(signal: AbortSignal): Promise<{ state: string; url: string }> {
    // WorkBuddy Desktop 5.12.2 cli/product.json selects this account-scoped native browser flow.
    const value = data(await this.request("/v2/plugin/auth/state?platform=workbuddy", "POST", signal));
    const state = text(value.state); if (!state || state.length > 2048) throw new WorkBuddyError("protocol");
    let url: URL; try { url = new URL(text(value.authUrl)); } catch { throw new WorkBuddyError("protocol"); }
    const fixture = this.origin !== WORKBUDDY_ORIGIN && url.origin === this.origin;
    if (url.username || url.password || (!fixture && (url.protocol !== "https:" || !HOSTS.has(url.hostname) || url.port))) throw new WorkBuddyError("protocol");
    return { state, url: url.href };
  }
  async login(state: string, signal: AbortSignal): Promise<{ credential: WorkBuddyCredential; account: { id: string; name: string } }> {
    const until = this.now() + 5 * 60_000;
    while (this.now() < until) {
      signal.throwIfAborted();
      const reply = await this.request(`/v2/plugin/auth/token?state=${encodeURIComponent(state)}`, "GET", signal);
      if (reply.body.code === 11217 || reply.status === 202) { await this.wait(signal); continue; }
      const value = data(reply); if (!text(value.accessToken)) throw new WorkBuddyError("protocol");
      const auth = credential(value, this.now()); return { credential: auth, account: await this.account(auth, signal) };
    }
    throw new WorkBuddyError("auth");
  }
  async account(auth: WorkBuddyCredential, signal: AbortSignal): Promise<{ id: string; name: string }> {
    const account = data(await this.request("/v2/plugin/account", "GET", signal, auth));
    const id = text(account.uid).trim(); if (!/^[a-zA-Z0-9_.:~@-]{1,128}$/.test(id)) throw new WorkBuddyError("account");
    if (account.type !== "personal" || account.enterpriseId) throw new WorkBuddyError("personal");
    return { id, name: text(account.nickname).slice(0, 160) || id };
  }
  async refresh(auth: WorkBuddyCredential, signal: AbortSignal): Promise<WorkBuddyCredential> {
    if (!auth.refreshToken) throw new WorkBuddyError("auth");
    const request = this.request;
    const reply = await request("/v2/plugin/auth/token/refresh", "POST", signal, auth);
    const value = data(reply); return credential({ ...value, refreshToken: value.refreshToken ?? auth.refreshToken, domain: value.domain ?? auth.domain }, this.now());
  }
  async status(auth: WorkBuddyCredential, account: string, signal: AbortSignal): Promise<WorkBuddyCheckin> {
    const reply = await this.request("/v2/billing/meter/checkin-activity-status", "POST", signal, auth, account), value = data(reply);
    const date = reply.date ? new Date(reply.date) : null;
    if (!date || !Number.isFinite(date.getTime())) throw new WorkBuddyError("protocol");
    const period = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(date);
    this.periods.set(account, { period, seen: this.now(), serverTime: date.getTime() });
    const amount = typeof value.daily_credit === "number" && Number.isFinite(value.daily_credit) && value.daily_credit >= 0 ? value.daily_credit : null;
    if (value.active === false) return { account, period, status: "unavailable", reward: null, claimedThisRequest: false };
    if (value.active !== true) throw new WorkBuddyError("protocol");
    if (value.today_checked_in === true || value.today_checked_in === 1) return { account, period, status: "claimed", reward: null, claimedThisRequest: false };
    if (value.today_checked_in !== false && value.today_checked_in !== 0) throw new WorkBuddyError("protocol");
    return { account, period, status: "ready", reward: amount, claimedThisRequest: false };
  }
  async claim(auth: WorkBuddyCredential, account: string, signal: AbortSignal): Promise<{ reward: number | null; confirmed: boolean }> {
    const reply = await this.request("/v2/billing/meter/daily-checkin", "POST", signal, auth, account), value = data(reply);
    const credit = reply.body.credit ?? value.credit;
    const reward = typeof credit === "number" && Number.isFinite(credit) && credit >= 0 ? credit : null;
    return { reward, confirmed: reward !== null };
  }
  assertPeriod(account: string, period: string): void {
    const value = this.periods.get(account); if (!value || value.period !== period) throw new WorkBuddyError("changed");
    const estimated = value.serverTime + this.now() - value.seen, until = Date.parse(`${period}T00:00:00+08:00`) + 24 * 60 * 60_000;
    if (estimated >= until - 10_000 || estimated < until - 24 * 60 * 60_000) throw new WorkBuddyError("changed");
  }
}
