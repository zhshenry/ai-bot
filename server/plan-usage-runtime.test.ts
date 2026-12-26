import { afterEach, expect, it, vi } from "vitest";
import { tmpdir } from "node:os";
import { clearPlanUsageCache, fileCredentialReader, loadPlanUsage, type PlanAccount } from "./plan-usage.ts";
import { recordCodexLimits, registerCodexUsage } from "./plan-usage-runtime.ts";
import * as processApi from "./procs.ts";

const account = (driver: PlanAccount["driver"]): PlanAccount => ({ driver, environment: { CODEX_HOME: tmpdir() }, id: driver, name: driver });
const json = (body: unknown, status = 200, headers?: Record<string, string>) => new Response(JSON.stringify(body), { status, headers });
const credentials = (token = "test-only") => ({ read: () => ({ token, expired: false, accountId: null }) });
afterEach(() => { clearPlanUsageCache(); vi.restoreAllMocks(); });

it("shares concurrent calls and observes both retry-after and successive cooldowns", async () => {
  const fetch = vi.fn(async () => json({}, 429, { "Retry-After": "420" }));
  const request = (now: number) => loadPlanUsage({ accounts: [account("claude")], fetch, now, refresh: true, credentials: credentials() });
  const [a] = await Promise.all([request(1), request(1)]);
  expect(a.providers[0].error).toContain("429");
  await request(360001);
  expect(fetch).toHaveBeenCalledTimes(1);
  await request(420002);
  await request(1200000);
  expect(fetch).toHaveBeenCalledTimes(2);
  await request(1320003);
  expect(fetch).toHaveBeenCalledTimes(3);
});

it("allows a manual retry or a new credential after three refused Codex reads", async () => {
  const fetch = vi.fn(async () => json({}, 401));
  const request = (now: number, token?: string, refresh?: boolean) => loadPlanUsage({ accounts: [account("codex")], fetch, now, refresh, credentials: credentials(token) });
  for (const t of [0, 50000, 100000, 150000]) await request(t);
  expect(fetch).toHaveBeenCalledTimes(3);
  await request(200000, "changed");
  await request(250000, undefined, true);
  expect(fetch).toHaveBeenCalledTimes(5);
});

it("uses the running Codex connection and its push only for its own home, excluding API keys", async () => {
  const fetch = vi.fn(async () => json({}));
  const hot = vi.fn(async () => ({ rateLimits: { primary: { usedPercent: 22, windowDurationMins: 300 } } }));
  const release = registerCodexUsage(tmpdir(), hot);
  try {
    const read = () => loadPlanUsage({ accounts: [account("codex")], fetch, credentials: credentials() });
    expect((await read()).providers[0].fiveHour.usedPercent).toBe(22);
    recordCodexLimits(tmpdir(), { rateLimits: { secondary: { usedPercent: 31, windowDurationMins: 10080 } } });
    expect((await read()).providers[0].weekly.usedPercent).toBe(31);
    const result = await loadPlanUsage({ accounts: [account("codex")], refresh: true, fetch,
      credentials: fileCredentialReader({ readText: () => JSON.stringify({ auth_mode: "apikey" }) }) });
    expect(result.providers[0].error).toContain("API Key");
    expect(hot).toHaveBeenCalledOnce();
    expect(fetch).not.toHaveBeenCalled();
  } finally { release(); }
});

it("keeps Cursor credentials out of Grok HTTP and forwards the xAI account ID only for OAuth", async () => {
  const fetch = vi.fn(async (_url: string, _opts: { headers: Record<string, string> }) => json({}));
  const cli = vi.spyOn(processApi, "execCli").mockImplementation((_cmd, args, _opts, done) =>
    done(null, args[0] === "--help" ? "  usage  show usage" : JSON.stringify({ plan: "Plus", usage: { period: "week", usedPercent: 55 } })));
  const run = (data: unknown) => loadPlanUsage({ accounts: [{ ...account("grok"), cli: "fixture" }], refresh: true, fetch,
    credentials: fileCredentialReader({ readText: () => JSON.stringify(data) }) });
  const result = await run({ "cursor::session": { key: "fake-private" } });
  expect(result.providers[0].weekly.usedPercent).toBe(55);
  expect(cli.mock.calls.map(call => call[1])).toEqual([["--help"], ["usage", "--json"]]);
  expect(fetch).not.toHaveBeenCalled();
  await run({ "https://auth.x.ai": { access_token: "fixture", userId: "account-a" }, "cursor::session": { key: "never" } });
  expect(fetch).toHaveBeenCalledTimes(3);
  for (const [, options] of fetch.mock.calls) expect(options.headers).toMatchObject({ "x-userid": "account-a", Authorization: "Bearer fixture" });
});

it("discards live readings and cached rows when the credential changes in one Codex home", async () => {
  const fetch = vi.fn(async () => json({ rateLimits: { primary: { usedPercent: 72, windowDurationMins: 300 } } }));
  const read = (token: string, now: number) => loadPlanUsage({ accounts: [account("codex")], fetch, now,
    credentials: { read: () => ({ token, accountId: token, expired: false, ...(!token && { channel: "api-key" as const }) }) } });
  recordCodexLimits(tmpdir(), { rateLimits: { primary: { usedPercent: 12, windowDurationMins: 300 } } });
  expect((await read("a", 1)).providers[0].fiveHour.usedPercent).toBe(12);
  expect((await read("", 1001)).providers[0].error).toContain("API Key");
  expect((await read("b", 46001)).providers[0].fiveHour.usedPercent).toBe(72);
  expect(fetch).toHaveBeenCalledOnce();
});

it("stops background Claude retries after a 400 until manual refresh or credential change", async () => {
  const fetch = vi.fn(async () => json({}, 400));
  for (const now of [0, 120000, 240000]) await loadPlanUsage({ accounts: [account("claude")], fetch, now, credentials: credentials() });
  expect(fetch).toHaveBeenCalledOnce();
});
