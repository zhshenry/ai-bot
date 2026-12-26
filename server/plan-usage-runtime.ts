import { createHmac, randomBytes } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { codexHome } from "./drivers/codex-identity.ts";
import { remoteFetch, remoteRoute } from "./github/mcp-network.ts";
import { nativeCliEnvironment } from "./native-cli-environment.ts";
import { execCli } from "./procs.ts";
import type { PlanAccount, PlanCredential, PlanFetch, PlanProviderRow, PlanUsageDeps } from "./plan-usage.ts";

type Reader = () => Promise<unknown>;
const readers = new Map<string, Reader>();
const pushes = new Map<string, { at: number; data: unknown }>();
let revision = 0;
const recent = new Map<string, { at: number; result: PlanProviderRow | null; revision: number }>();
const userByHome = new Map<string, string>();

export function registerCodexUsage(home: string | null, read: Reader) {
  if (home) readers.set(home, read);
  return () => { if (home && readers.get(home) === read) readers.delete(home); };
}

export function recordCodexLimits(home: string | null, data: unknown) {
  if (!home) return;
  pushes.set(home, { at: Date.now(), data });
  if (pushes.size > 100) pushes.delete(pushes.keys().next().value!);
  revision++;
}

const secret = randomBytes(32);
export function usageFingerprint(key: string) {
  return createHmac("sha256", secret).update(key).digest("hex");
}

const inFlight = new Map<string, Promise<PlanProviderRow | null>>();
const backoff = new Map<string, { rate: number; auth: number; until: number; result: PlanProviderRow }>();
const renewed = new Map<string, number>();
const supportsUsage = new Map<string, boolean>();

export function clearUsageGuards() {
  recent.clear();
  userByHome.clear();
  revision++;
  backoff.clear();
  renewed.clear();
  supportsUsage.clear();
  pushes.clear();
}

function retryDelay(raw: string | null | undefined, now: number) {
  if (!raw) return 0;
  const ms = /^\d+$/.test(raw) ? Number(raw) * 1000 : Date.parse(raw) - now;
  return Number.isFinite(ms) && ms > 0 ? ms : 0;
}

export function usageGuard(account: PlanAccount, credential: PlanCredential, deps: PlanUsageDeps,
  request: (deps: PlanUsageDeps) => Promise<PlanProviderRow | null>) {
  const key = usageFingerprint(JSON.stringify([account, credential]));
  if (account.driver === "codex") {
    const home = codexHome(nativeCliEnvironment(account.environment));
    if (home) {
      const user = usageFingerprint(JSON.stringify(credential));
      if (userByHome.has(home) && userByHome.get(home) !== user) {
        readers.delete(home);
        pushes.delete(home);
        revision++;
      }
      userByHome.set(home, user);
    }
  }
  const running = inFlight.get(key);
  if (running) return running;
  const prior = backoff.get(key);
  const now = deps.now?.() ?? Date.now();
  const cached = recent.get(key), stamp = revision;
  if (!deps.refresh && cached && cached.revision === stamp && now - cached.at < 45_000) return Promise.resolve(cached.result);
  if (prior && (prior.until > now || (!deps.refresh && prior.auth >= (account.driver === "codex" ? 3 : 1)))) return Promise.resolve(prior.result);
  let limited = false, unauthorized = false, delay = 0;
  const run = request({ ...deps, fetch: async (url, init) => {
    const response = await deps.fetch(url, { ...init, redirect: "manual" });
    if (response.status === 429) {
      limited = true;
      delay = Math.max(delay, retryDelay(response.headers?.get("retry-after"), now));
    }
    if (response.status === 401 || response.status === 403 || (response.status === 400 && account.driver === "claude")) unauthorized = true;
    return response;
  } }).then(result => {
    if (!result || result.ok || (!limited && !unauthorized)) {
      backoff.delete(key);
      return result;
    }
    const rate = limited ? Math.min(4, (prior?.rate ?? 0) + 1) : 0;
    const auth = unauthorized ? (prior?.auth ?? 0) + 1 : 0;
    const until = rate ? now + Math.max(delay, [5, 15, 30, 60][rate - 1] * 60_000) : 0;
    const row = limited ? { ...result, error: "429 · Retry in " + Math.ceil((until - now) / 60_000) + " min" } : result;
    backoff.set(key, { rate, auth, until, result: row });
    if (backoff.size > 256) backoff.delete(backoff.keys().next().value!);
    return row;
  }).then(result => {
    recent.set(key, { at: now, result, revision: stamp });
    if (recent.size > 256) recent.delete(recent.keys().next().value!);
    return result;
  }).finally(() => inFlight.delete(key));
  inFlight.set(key, run);
  return run;
}

export function planTransport(account: PlanAccount, dir?: string): PlanFetch {
  const env = { ...process.env, ...account.environment };
  if (dir) {
    try {
      const file = join(dir, "settings.json");
      if (statSync(file).size < 1_000_000) {
        const source = JSON.parse(readFileSync(file, "utf8")).env;
        for (const key of ["HTTPS_PROXY", "HTTP_PROXY", "NO_PROXY"]) {
          const value = source?.[key] ?? source?.[key.toLowerCase()];
          if (typeof value === "string") {
            delete env[key.toLowerCase()];
            env[key] = value;
          }
        }
      }
    } catch { /* Optional user settings. */ }
  }
  return (target, init) => {
    const route = remoteRoute(target, env);
    const send = route && !route.direct ? remoteFetch(target, route) : globalThis.fetch;
    return send(target, { ...init, redirect: "error", credentials: "omit" });
  };
}

export async function codexUsage(account: PlanAccount, cold: boolean, deps: PlanUsageDeps) {
  const home = codexHome(nativeCliEnvironment(account.environment));
  if (!home) return;
  const reader = readers.get(home);
  const push = pushes.get(home);
  if (!cold && !deps.refresh && push && Date.now() - push.at < 45_000) return push.data;
  if (!cold) return reader?.().catch(() => undefined);
  if (!account.cli) return;
  const env = Object.fromEntries(Object.entries(account.environment).filter((e): e is [string, string] => typeof e[1] === "string"));
  const { withCodexConversationRpc } = await import("./codex-conversations.ts");
  return withCodexConversationRpc(account.cli, env, AbortSignal.timeout(deps.timeoutMs ?? 8000), async request => {
    const identity = await request("account/read", { refreshToken: true });
    if (!identity?.account || identity.account.type !== "chatgpt") return;
    return request("account/rateLimits/read", {});
  }).catch(() => undefined);
}

function grokCommand(account: PlanAccount, args: string[], deps: PlanUsageDeps) {
  return new Promise<string>((resolve, reject) => {
    if (!account.cli) return reject(new Error("Missing Grok executable"));
    execCli(account.cli, args, { env: nativeCliEnvironment(account.environment), timeout: deps.timeoutMs ?? 8000,
      maxBuffer: 1_000_000, windowsHide: true }, (err, out) => err ? reject(err) : resolve(out));
  });
}

export async function refreshGrok(account: PlanAccount, deps: PlanUsageDeps) {
  const key = usageFingerprint(JSON.stringify(account));
  const now = deps.now?.() ?? Date.now();
  if (now - (renewed.get(key) ?? -Infinity) < 300_000) return;
  renewed.set(key, now);
  await grokCommand(account, ["sessions", "list"], deps);
  return deps.credentials.read(account);
}

export async function grokUsage(account: PlanAccount, deps: PlanUsageDeps) {
  if (!account.cli) return;
  if (!supportsUsage.has(account.cli)) {
    const help = await grokCommand(account, ["--help"], deps);
    supportsUsage.set(account.cli, /^\s*usage\b/im.test(help));
  }
  if (!supportsUsage.get(account.cli)) return;
  return JSON.parse(await grokCommand(account, ["usage", "--json"], deps));
}

interface HttpResult {
  status: number;
  ok: boolean;
  body: unknown;
}

export async function fetchJson(
  fetchImpl: PlanFetch,
  url: string,
  headers: Record<string, string>,
  timeoutMs: number,
): Promise<HttpResult> {
  try {
    const response = await fetchImpl(url, { headers, signal: AbortSignal.timeout(timeoutMs) });
    let text = "";
    try {
      text = await response.text();
    } catch {
      text = "";
    }
    let body: unknown = null;
    if (text.trim()) {
      try {
        body = JSON.parse(text) as unknown;
      } catch {
        body = null;
      }
    }
    return { status: response.status, ok: response.ok, body };
  } catch {
    return { status: 0, ok: false, body: null };
  }
}
