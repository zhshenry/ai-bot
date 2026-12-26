import { join } from "node:path";
import { rmSync } from "node:fs";
import { createUnknownAppFixture, UNKNOWN_TEST_MCP_ID, UNKNOWN_TEST_ORIGINS } from "./testing/unknown-app-fixture.ts";
import { ManagedApps } from "./managed-apps.ts";
import { AppHost } from "./app-host.ts";
import { expect, it, vi, onTestFinished } from "vitest";
import { AppApprovals, AppInvalidated, decision, operationDigest, type ApprovalBinding, type ApprovalPort } from "./app-approval.ts";

const binding: ApprovalBinding = {
  approvalId: "1", botId: "alice", source: "enterprise", appId: "travel", connectorId: "office",
  instanceId: "a", accountIdentity: "alice", grantInstance: "grant", connectionEpoch: 1,
  packageSha256: "digest", capabilityId: "submit", operationDigest: operationDigest({ to: "a", amount: 1 }),
};
const required = { operation: "write", confirmation: "required" } as const;
const port = (mode: ApprovalPort["mode"]) => ({ mode, open: vi.fn(), settle: vi.fn() });

it("normalizes object order but retains recipients, amount, and attachment order", () => {
  expect(operationDigest({ amount: 1, to: "a" })).toBe(binding.operationDigest);
  expect(operationDigest({ amount: 2, to: "a" })).not.toBe(binding.operationDigest);
  expect(operationDigest(["b", "a"])).not.toBe(operationDigest(["a", "b"]));
});

it("applies host policy above connector policy", () => {
  for (const mode of ["ask", "auto", "full"] as const) {
    const check = (operation: "read" | "write" | "transaction" | "outbound", confirmation: "always" | "required" | "inherit", p: ApprovalPort = port(mode)) =>
      decision(p, { operation, confirmation }, "managed_tool", binding);
    expect(check("read", "inherit")).toBe(mode === "ask" ? "ask" : "allowed");
    expect(check("write", "required", { ...port(mode), remembered: () => true })).toBe(mode === "full" ? "allowed" : "ask");
    expect(check("write", "inherit", { ...port(mode), remembered: () => true })).toBe(mode === "ask" ? "ask" : "allowed");
    expect(check("outbound", "inherit", { ...port(mode), draftOnly: true })).toBe("denied");
    expect(check("outbound", "required", { ...port(mode), outbound: { policy: "ask" } })).toBe("ask");
    expect(check("outbound", "inherit", { ...port(mode), outbound: { policy: "allow" } })).toBe(mode === "full" ? "allowed" : "ask");
    expect(check("write", "always")).toBe("ask");
    expect(check("transaction", "inherit")).toBe("ask");
  }
});

it.each(Object.keys(binding))("invalidates %s once and immediately releases the awaiting caller", async key => {
  const cards = new AppApprovals();
  const p = port("auto");
  let changed = false;
  const pending = cards.request("t", p, new AbortController().signal, "submit", "summary", required,
    id => ({ ...binding, approvalId: id, ...(changed ? { [key]: "changed" } : {}) }));
  const id = p.open.mock.calls[0]![0];
  changed = true;
  cards.recheck();
  changed = false;
  expect(cards.answer("t", id, true)).toBe("unavailable");
  await expect(pending).rejects.toThrow(AppInvalidated);
  expect(p.settle).toHaveBeenCalledExactlyOnceWith(id, "invalidated");
});

it("checks at click time, refuses other threads, aborts and consumes decisions exactly once", async () => {
  for (const scenario of ["abort", "stale", "ok"]) {
    const cards = new AppApprovals();
    const p = port("ask");
    const abort = new AbortController();
    let valid = true;
    const pending = cards.request("t", p, abort.signal, "submit", "summary", required,
      id => valid ? { ...binding, approvalId: id } : undefined);
    const id = p.open.mock.calls[0]![0];
    expect(cards.answer("other", id, true)).toBe("unavailable");
    if (scenario === "abort") abort.abort();
    valid = scenario !== "stale";
    cards.answer("t", id, true);
    if (scenario === "ok") expect(await pending).toBe(true);
    else await expect(pending).rejects.toThrow(AppInvalidated);
    expect(cards.answer("t", id, true)).toBe("unavailable");
    expect(p.settle).toHaveBeenCalledTimes(1);
  }
});

it("uses a real signed application and releases chat when the Vault ceiling changes during approval", async () => {
  const fixture = createUnknownAppFixture();
  onTestFinished(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); rmSync(fixture.root, { recursive: true, force: true }); });
  fixture.stage({ version: "1.0.0" });
  vi.stubEnv("AI_BOT_ENTERPRISE_APP_ORIGINS", UNKNOWN_TEST_ORIGINS.join(","));
  const login = { id: "cred", username: "Alice", site: "travel.acme.invalid", hosts: ["travel.acme.invalid"],
    exactHost: true, readOnly: false, bots: "all" as const, hasTotp: false, createdAt: 1, updatedAt: 1, source: "settings" as const };
  const root = join(fixture.root, "owner");
  const host = new AppHost(root, fixture.source, { lookupLogin: id => id === login.id ? login : undefined });
  const bot = { id: "b", name: "Bot", profile: "bot:b" };
  const apps = new ManagedApps(root, "0.3.0", () => [bot]);
  Object.assign(apps, { hosts: [host] });
  const id = UNKNOWN_TEST_MCP_ID;
  await host.refresh();
  await host.install(id, host.prepare(id).token, AbortSignal.timeout(5000));
  expect(() => host.createInstance(id, { accountIdentity: "Bob", vaultCredentialId: login.id })).toThrow();
  const instance = host.createInstance(id, { accountIdentity: "Alice", vaultCredentialId: login.id });
  const digest = host.list().flatMap(a => a.sources).find(w => w.key === "enterprise:" + id)!.digest!;
  host.setBotCapabilities(id, digest, bot, { instanceId: instance.instanceId,
    capabilities: { "travel.book": true, "travel.search": true } });
  const approval = port("auto");
  const turn = { approval, bot, threadId: "t", signal: AbortSignal.timeout(5000), valid: () => true,
    browser: vi.fn(), takeover: vi.fn() };
  const remote = vi.fn<typeof fetch>();
  vi.stubGlobal("fetch", remote);
  const input = { key: "enterprise:" + id, tool: "create_booking", input: { destination: "test" } };
  const waiting = apps.invoke(input, turn);
  await vi.waitFor(() => expect(approval.open).toHaveBeenCalledOnce());
  login.readOnly = true;
  apps.approvals.recheck();
  expect(await waiting).toMatchObject({ status: "invalidated" });
  expect(approval.settle).toHaveBeenCalledExactlyOnceWith(approval.open.mock.calls[0]![0], "invalidated");
  await expect(apps.invoke(input, turn)).rejects.toThrow();
  expect(remote).not.toHaveBeenCalled();
  expect(host.active(bot)[0]?.authorizedCapabilities).toEqual(["travel.search"]);
  login.readOnly = false;
  expect(apps.approvals.answer("t", approval.open.mock.calls[0]![0], true)).toBe("unavailable");
  remote.mockResolvedValue(new Response(null, { status: 403 }));
  expect(await apps.invoke(input, { ...turn, approval: port("full") })).toMatchObject({ status: "account-denied" });
});
