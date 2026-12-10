import { afterEach, describe, expect, test, vi } from "vitest";
import { OfficeCommandError } from "./cli.ts";
import { parseWelinkAuth, WelinkAuth, registerWelinkToolHost, withWelinkTool } from "./welink-auth.ts";

const owner = "z00123456";
const valid = (time = "1h", account = owner) => `UID: ${account}\nUser Token: valid (expires in ${time})\nRefresh Token: valid`;
const expired = `UID: ${owner}\nUser Token: expired\nRefresh Token: valid`;
const expiredHint = `UID: ${owner}\nUser Token: EXPIRED\nHint: Token will auto-refresh on next command.`;
const cleanup: Array<() => void> = [];
afterEach(() => { for (const close of cleanup.splice(0)) close(); });

function fixture(initial = valid()) {
  let status = initial, active = true, now = 1000;
  let read: (signal?: AbortSignal) => Promise<string> = async () => status;
  let refresh: (signal?: AbortSignal) => Promise<string> = async () => { status = valid(); return "{}"; };
  const runner = { run: vi.fn(async (args: string[], _timeout?: number, signal?: AbortSignal) => args[0] === "auth" ? read(signal) : refresh(signal)), login: vi.fn() };
  const auth = new WelinkAuth(runner, owner, () => active, () => now); cleanup.push(() => auth.close());
  return { auth, runner, status(value: string) { status = value; }, active(value: boolean) { active = value; }, advance(ms: number) { now += ms; },
    read(value: typeof read) { read = value; }, refresh(value: typeof refresh) { refresh = value; },
    renewals: () => runner.run.mock.calls.filter(([args]) => args[0] === "im").length,
  };
}
function deferred<T>() { let resolve!: (value: T) => void; const promise = new Promise<T>(done => { resolve = done; }); return { promise, resolve }; }

describe("WeLink login maintenance", () => {
  test.each([
    ["\u001b[32mUID: Z00123456\u001b[0m\nUser Token: valid (expires in 1h 2m 3s)", { state: "ready", account: owner, remaining: 3_723_000 }],
    ["UID: z00123456\nStatus: authenticated", { state: "ready", account: owner }],
    [expired, { state: "refreshable", account: owner }],
    [expiredHint, { state: "refreshable", account: owner }],
    [`\u001b[33m${expiredHint}\u001b[0m`, { state: "refreshable", account: owner }],
    [expiredHint.replace(owner, ""), { state: "needs-login" }],
    [`UID: ${owner}\nUser Token: EXPIRED`, { state: "needs-login" }],
    [`${expiredHint}\nRefresh Token: revoked`, { state: "needs-login" }],
    [`${expiredHint}\nStatus: logged out`, { state: "needs-login" }],
    [expiredHint.replace("Token will auto-refresh on next command.", "Token auto-refresh failed."), { state: "needs-login" }],
    ["UID: z00123456\nUser Token: expired\nRefresh Token: expired", { state: "needs-login" }],
    ["Status: logged out", { state: "needs-login" }],
    ["User Token: valid (expires in 1h)", { state: "needs-login" }],
    ["cannot connect to WeLink PC\nUID: z00123456\nUser Token: valid", { state: "client-closed" }],
    ["unrecognized output", { state: "unavailable" }],
  ])("interprets CLI status %s", (raw, expected) => { expect(parseWelinkAuth(raw as string)).toMatchObject(expected); });

  test("an explicit auto-refresh hint uses one shared readonly renewal and verifies the new-format status", async () => {
    const f = fixture(expiredHint), gate = deferred<string>();
    f.refresh(async () => { await gate.promise; f.status(`UID: ${owner}\nUser Token: valid (expires in 29m33s)`); return "{}"; });
    const checks = Promise.allSettled([f.auth.check(true), f.auth.ready(new AbortController().signal)]);
    await expect.poll(() => f.renewals()).toBe(1); expect(f.auth.snapshot().state).toBe("renewing");
    gate.resolve(""); expect((await checks).every(result => result.status === "fulfilled")).toBe(true);
    expect(f.auth.snapshot()).toMatchObject({ state: "ready", lastRecovery: { result: "renewed" } });
    expect(f.renewals()).toBe(1); expect(f.runner.login).not.toHaveBeenCalled();
  });

  test("a stale auto-refresh hint cannot repeatedly retry a rejected refresh credential", async () => {
    const f = fixture(expiredHint); f.refresh(async () => { throw new OfficeCommandError("Refresh Token: revoked"); });
    expect(await f.auth.check(true)).toMatchObject({ state: "needs-login" });
    f.advance(600_000); expect(await f.auth.check(true)).toMatchObject({ state: "needs-login" }); expect(f.renewals()).toBe(1);
  });

  test("expired status in nonzero CLI diagnostics still follows the same recovery path", async () => {
    const f = fixture(), nowReady = valid(); let refreshed = false;
    f.read(async () => { if (!refreshed) throw new OfficeCommandError(expiredHint, { exitCode: 1 }); return nowReady; });
    f.refresh(async () => { refreshed = true; return "{}"; });
    expect(await f.auth.check(true)).toMatchObject({ state: "ready", lastRecovery: { result: "renewed" } }); expect(f.renewals()).toBe(1);
  });

  test.each([{ timedOut: true }, { cancelled: true }])("incomplete status output cannot authenticate after %j", async details => {
    const f = fixture(); f.read(async () => { throw new OfficeCommandError(valid(), details); });
    expect(await f.auth.check(true)).toMatchObject({ state: "unavailable" }); expect(f.renewals()).toBe(0);
  });

  test("caches minute health checks but checks account again before a tool", async () => {
    const f = fixture(); expect(await f.auth.check()).toMatchObject({ state: "ready" });
    await f.auth.check(); expect(f.runner.run).toHaveBeenCalledTimes(1);
    f.status(valid("1h", "z00987654")); await expect(f.auth.ready(new AbortController().signal)).rejects.toThrow("account-changed");
    expect(f.renewals()).toBe(0); expect(f.auth.snapshot()).toEqual({ state: "account-changed", checkedAt: 1000, lastReadyAt: 1000 });
    f.advance(60_000); await f.auth.check(); expect(f.runner.run).toHaveBeenCalledTimes(3);
  });

  test("records the last usable login and a failed renewal cooldown, then clears it after recovery", async () => {
    const f = fixture();
    expect(await f.auth.check(true)).toMatchObject({ state: "ready", lastReadyAt: 1000 });
    f.advance(60_000); f.status(expired); f.refresh(async () => { throw new Error("owned fixture offline"); });
    expect(await f.auth.check(true)).toMatchObject({ state: "unavailable", lastReadyAt: 1000, lastRecovery: { at: 61_000, result: "failed" }, nextRetryAt: 91_000 });
    f.advance(30_000); f.refresh(async () => { f.status(valid()); return "{}"; });
    const restored = await f.auth.check(true);
    expect(restored).toMatchObject({ state: "ready", lastReadyAt: 91_000, lastRecovery: { at: 91_000, result: "renewed" } });
    expect(restored).not.toHaveProperty("nextRetryAt");
  });

  test("a still usable token without a verified extension is not reported as renewed", async () => {
    const f = fixture(valid("4m")); f.refresh(async () => "{}");
    expect(await f.auth.check(true)).toMatchObject({ state: "ready", lastReadyAt: 1000, lastRecovery: { at: 1000, result: "unchanged" }, nextRetryAt: 301_000 });
  });

  test("a failed status probe retains the last success without inventing a renewal attempt", async () => {
    const f = fixture(); await f.auth.check(true); f.advance(60_000); f.read(async () => { throw new Error("owned probe failure"); });
    expect(await f.auth.check(true)).toMatchObject({ state: "unavailable", lastReadyAt: 1000 });
    expect(f.auth.snapshot()).not.toHaveProperty("lastRecovery"); expect(f.renewals()).toBe(0);
  });

  test("background and concurrent tool checks share one readonly renewal", async () => {
    const f = fixture(expired), gate = deferred<string>(); f.refresh(async () => { await gate.promise; f.status(valid()); return "{}"; });
    const checks = [f.auth.check(), f.auth.ready(new AbortController().signal), f.auth.check(true)];
    await expect.poll(() => f.renewals()).toBe(1); expect(f.auth.snapshot().state).toBe("renewing");
    gate.resolve(""); await Promise.all(checks); expect(f.auth.snapshot().state).toBe("ready");
    expect(f.runner.run.mock.calls.map(([args]) => args)).toEqual([["auth", "status"], ["im", "query-recent-conversation", "--count", "1"], ["auth", "status"]]);
    expect(f.runner.login).not.toHaveBeenCalled();
  });

  test("one canceled waiter does not cancel the other callers' renewal", async () => {
    const f = fixture(expired), gate = deferred<string>(), consumer = new AbortController();
    f.refresh(async signal => { await gate.promise; expect(signal?.aborted).toBe(false); f.status(valid()); return "{}"; });
    const survivor = f.auth.check(), canceled = f.auth.check(true, consumer.signal);
    consumer.abort(); await expect(canceled).rejects.toThrow(); gate.resolve(""); expect((await survivor).state).toBe("ready");
  });

  test.each(["closed", "removed"])("%s binding prevents refresh completion", async kind => {
    const f = fixture(expired), gate = deferred<string>();
    f.refresh(async () => { await gate.promise; return "{}"; }); const pending = f.auth.check();
    await expect.poll(() => f.renewals()).toBe(1);
    if (kind === "closed") f.auth.close(); else f.active(false);
    gate.resolve(""); await expect(pending).rejects.toThrow(); expect(f.runner.run).toHaveBeenCalledTimes(2);
  });

  test("reauthorization can invalidate an old check without clearing the replacement check", async () => {
    const f = fixture(), first = deferred<string>(), second = deferred<string>();
    f.read(() => first.promise); const obsolete = f.auth.check(); f.auth.invalidate();
    f.read(() => second.promise); const current = f.auth.check(); first.resolve(valid()); await expect(obsolete).rejects.toThrow();
    const joined = f.auth.check(true); expect(f.runner.run).toHaveBeenCalledTimes(2);
    second.resolve(valid()); await Promise.all([current, joined]); expect(f.auth.snapshot().state).toBe("ready");
  });

  test("backoff avoids repeated refresh and an actually expired token overrides near-expiry cooldown", async () => {
    const f = fixture(valid("4m")); f.refresh(async () => "{}");
    await f.auth.check(true); await f.auth.check(true); expect(f.renewals()).toBe(1);
    f.status(expired); f.refresh(async () => { throw new OfficeCommandError("network down"); });
    expect((await f.auth.check(true)).state).toBe("unavailable"); expect(f.renewals()).toBe(2);
    f.advance(29_999); await f.auth.check(true); expect(f.renewals()).toBe(2);
    f.advance(1); await f.auth.check(true); expect(f.renewals()).toBe(3);
    f.advance(59_999); await f.auth.check(true); expect(f.renewals()).toBe(3);
    f.advance(1); f.refresh(async () => { f.status(valid()); return "{}"; });
    expect((await f.auth.check(true)).state).toBe("ready"); expect(f.renewals()).toBe(4);
  });

  test("failed optional early renewal keeps a still-valid token online", async () => {
    const f = fixture(valid("2m")); f.refresh(async () => { throw new OfficeCommandError("scan QR code"); });
    expect((await f.auth.check(true)).state).toBe("ready"); expect(f.runner.login).not.toHaveBeenCalled();
  });

  test("a fresh token clears the previous expiry cooldown so a later expiry can recover immediately", async () => {
    const f = fixture(expired); await f.auth.check(true); expect(f.renewals()).toBe(1);
    f.advance(60_000); f.status(expired); expect((await f.auth.check(true)).state).toBe("ready"); expect(f.renewals()).toBe(2);
  });

  test("an invalid refresh credential requires login without looping on cached CLI validity", async () => {
    const f = fixture(expired); f.refresh(async () => { throw new OfficeCommandError("Refresh Token: invalid"); });
    expect((await f.auth.check(true)).state).toBe("needs-login");
    f.advance(600_000); expect((await f.auth.check(true)).state).toBe("needs-login"); expect(f.renewals()).toBe(1);
    f.auth.invalidate(); f.refresh(async () => { f.status(valid()); return "{}"; }); expect((await f.auth.check(true)).state).toBe("ready");
  });

  test("rechecks identity after a refresh before making the connection usable", async () => {
    const f = fixture(expired); f.refresh(async () => { f.status(valid("1h", "z00987654")); return "{}"; });
    await expect(f.auth.ready(new AbortController().signal)).rejects.toThrow("account-changed");
    expect(f.auth.snapshot()).not.toHaveProperty("account");
  });

  test("uses failed CLI diagnostics privately, without returning credentials", async () => {
    const f = fixture(); f.read(async () => { throw new OfficeCommandError("User Token: expired\nRefresh Token: invalid\nsecret=private"); });
    expect(await f.auth.check(true)).toEqual({ state: "needs-login", checkedAt: 1000 }); expect(f.renewals()).toBe(0);
    expect(String(new OfficeCommandError("private"))).not.toContain("private");
  });

  test("unknown CLI failure and unavailable client do not start login or claim online", async () => {
    const f = fixture(); f.read(async () => { throw new Error("unexpected"); });
    expect((await f.auth.check(true)).state).toBe("unavailable");
    f.read(async () => "cannot connect to WeLink PC"); expect((await f.auth.check(true)).state).toBe("client-closed");
    expect(f.renewals()).toBe(0); expect(f.runner.login).not.toHaveBeenCalled();
  });
});

test("only native WeLink business calls go through the host and a stale host disposer cannot clear its replacement", async () => {
  const first = vi.fn(), host = vi.fn(async (_binding, _tool, _signal, invoke) => invoke()), invoke = vi.fn(async () => ({}));
  const old = registerWelinkToolHost(first); cleanup.push(registerWelinkToolHost(host)); old();
  const binding = { executable: "fixture", account: owner }, signal = new AbortController().signal;
  for (const name of ["WELINK_READ", "WELINK_WRITE"]) await withWelinkTool(binding, "tools/call", { name }, signal, invoke);
  for (const [target, method, params] of [[undefined, "tools/call", { name: "WELINK_READ" }], [binding, "initialize", {}], [binding, "tools/call", { name: "WELINK_HELP" }]] as const) await withWelinkTool(target, method, params, signal, invoke);
  expect(host).toHaveBeenCalledTimes(2); expect(first).not.toHaveBeenCalled(); expect(invoke).toHaveBeenCalledTimes(5);
});
