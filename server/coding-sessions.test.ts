import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { NativeCliApps } from "./native-cli-apps.ts";
import { createCodingSessions } from "./coding-sessions.ts";
import { codexEvidence } from "./codex-capabilities.ts";
import { invalidateLocalConnection, localConnectorGuard } from "./desktop-apps/connector.ts";
import { observeCoding } from "./coding-observation.ts";
import type { SendTurnInput } from "./contracts.ts";

const input = { botId: "a", threadId: "local", messageId: "message" };
const target = { botId: "a", threadId: "local", sessionId: "alpha", application: "codex" };
const parent: SendTurnInput = { botId: "a", threadId: "local", text: "" };
const reply = (value: object) => ({ ok: true, text: JSON.stringify(value) });
let file: string, dispose: () => void;
beforeEach(() => {
  vi.useFakeTimers();
  file = mkdtempSync(join(tmpdir(), "coding-session-"));
});
afterEach(() => {
  dispose?.();
  vi.useRealTimers();
  rmSync(file, { recursive: true, force: true });
});

function fixture() {
  const env = { owner: true, access: true, control: true, id: "alpha", turn: "turn-1", project: file, key: "a", lose: false, state: "inProgress" };
  const write = vi.fn(), deliver = vi.fn(), recordQueue = vi.fn(), recordReceipt = vi.fn();
  const apps: NativeCliApps = {
    list: () => [{ id: "codex", name: "Codex" }], run: vi.fn(),
    captureSource: id => localConnectorGuard(id, "session"),
    codexEvidence: id => codexEvidence(parent.botId!, id, env.key, {}),
    control: async (query, _turn, _signal, approve) => {
      if (query.action === "status") return reply({ threadId: env.id, profileKey: env.key, project: env.project,
        status: env.state === "inProgress" ? "active" : "idle", canControlCurrentTurn: true,
        activeTurnId: env.state === "inProgress" ? env.turn : null, latestTurn: { status: env.state, id: env.turn } });
      if (!await approve({})) throw new Error("Not confirmed");
      write(query);
      if (query.action === "queue") return { ok: !env.lose, text: JSON.stringify({ status: env.lose ? "unverified" : "queued", receiptId: crypto.randomUUID() }) };
      if (env.lose) throw new Error("response lost");
      return reply({ status: query.action === "interrupt" ? "interrupted" : "instructionAccepted" });
    },
  };
  const host = createCodingSessions({ file: join(file, "subscriptions.json"), apps, configs: () => ({}),
    parent: (bot, thread) => env.owner && bot === "a" && thread === "local" ? { ...parent, toolScope: { deny: [
      ...(!env.access ? ["native:codex_threads"] : []), ...(!env.control ? ["native:run_cli"] : []),
    ] } } : undefined,
    messages: () => [{ id: "message", turnId: "origin", kind: "activity", tool: { name: "run_cli", input: JSON.stringify({ application: "codex", task: "fixture", threadId: "alpha" }), ok: true, output: "done" } }],
    recordQueue, recordReceipt, deliver });
  dispose = host.dispose;
  const inspect = () => host.handle({ ...input, action: "inspect" });
  return { ...host, inspect, env, write, deliver, recordQueue, recordReceipt, apps };
}

it.each(["thread", "bot", "turn", "message", "target", "access", "control", "account", "connection", "owner"])("keeps late Codex receipts scoped after a change to %s", change => {
  const { forTurn, env, recordReceipt } = fixture();
  const bind = (bot: string, thread: string) => forTurn(bot, thread, id => id === "item" ? "message" : undefined).bindCodexReceipt!;
  const receipt = { status: "accepted", sessionId: "alpha" } as const;
  const write = bind("a", "local")("origin", "item", "codex")!;
  write(receipt);
  expect(recordReceipt).toHaveBeenCalledExactlyOnceWith("local", "message", receipt);
  recordReceipt.mockClear();
  if (change === "owner") env.owner = false;
  if (change === "access") env.access = false;
  if (change === "control") env.control = false;
  if (change === "account") env.key = "b";
  if (change === "connection") invalidateLocalConnection("codex");
  const stale = ["bot", "thread", "turn", "message"].includes(change)
    ? bind(change === "bot" ? "other" : "a", change === "thread" ? "other" : "local")(
      change === "turn" ? "other" : "origin", change === "message" ? "other" : "item", "codex")
    : write;
  stale?.({ status: "completed", sessionId: change === "target" ? "other" : "alpha" });
  expect(recordReceipt).not.toHaveBeenCalled();
});

it.each(["turn", "key", "project", "id", "owner", "access", "control", "connection", "expired", "messageId"] as const)("refuses stale %s before writing", async change => {
  const { inspect, handle, env, write } = fixture();
  const prior = await inspect();
  expect(prior?.actions).toContain("stop");
  if (change === "connection") invalidateLocalConnection("codex");
  else if (change === "expired") await vi.advanceTimersByTimeAsync(61000);
  else if (change === "owner" || change === "access" || change === "control") env[change] = false;
  else if (change !== "messageId") env[change] = "changed";
  expect(await handle({ ...input, action: "stop", token: prior?.token, messageId: change === "messageId" ? "other" : "message" })).toBeUndefined();
  expect(write).not.toHaveBeenCalled();
});

it.each([["stop", "interrupt", "stopped"], ["queue", "queue", "queued"], ["steer", "steer", "accepted"]] as const)("allows exactly one %s on the pinned execution", async (action, op, outcome) => {
  const { inspect, handle, write } = fixture();
  const token = (await inspect())!.token;
  const body = { ...input, token, action, message: action === "stop" ? undefined : "verify tests" };
  const results = await Promise.all([handle(body), handle(body)]);
  expect(results.filter(Boolean)).toMatchObject([{ outcome }]);
  expect(write).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ action: op, threadId: "alpha", turnId: "turn-1" }));
});

it.each([true, false])("records the original queue receipt without resending (lost response %s)", async lose => {
  const { inspect, env, handle, recordQueue, write } = fixture();
  env.lose = lose;
  const token = (await inspect())!.token;
  const result = await handle({ ...input, action: "queue", token, message: "verify tests" });
  expect(result?.outcome).toBe(lose ? "unverified" : "queued");
  expect(recordQueue).toHaveBeenCalledExactlyOnceWith(expect.objectContaining(target), expect.any(String), !lose);
  expect(write).toHaveBeenCalledOnce();
});

it("does not turn a lost receipt into success or replay it", async () => {
  const { inspect, env, handle, write } = fixture();
  env.lose = true;
  const token = (await inspect())!.token;
  expect(await handle({ ...input, action: "stop", token })).toMatchObject({ state: "unknown", outcome: "unverified" });
  expect(await handle({ ...input, action: "stop", token })).toBeUndefined();
  expect(write).toHaveBeenCalledOnce();
});

it("confirms an original task once and delivers once only after real completion", async () => {
  const { watch, env, deliver, inspect } = fixture();
  const approve = vi.fn(async () => true);
  expect(await watch(target, true, new AbortController().signal, approve)).toBe(true);
  expect(approve).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({ turn: "turn-1", session: "alpha" }));
  expect((await inspect())?.tracking).toBe(true);
  env.state = "completed";
  await vi.advanceTimersByTimeAsync(90000);
  expect(deliver).toHaveBeenCalledOnce();
  expect(deliver.mock.calls[0].slice(0, 2)).toEqual([target, "completed"]);
});

it("reports an unverified task once when the original service no longer knows the selected session", async () => {
  const { watch, env, deliver } = fixture();
  expect(await watch(target, true, new AbortController().signal, async () => true)).toBe(true);
  env.id = "different";
  await vi.advanceTimersByTimeAsync(60000);
  expect(deliver.mock.calls).toEqual([[target, "unverified", undefined]]);
});

it("shows only explicit approval or user input as requiring attention", async () => {
  const { apps, inspect } = fixture();
  let approval = false;
  apps.control = async () => reply({ threadId: "alpha", activeTurnId: "turn-1", profileKey: "a", project: file,
    ...(approval ? { activeFlags: ["waitingOnApproval"] } : { activeTools: 1 }), status: "active", canControlCurrentTurn: true });
  expect(await inspect()).toMatchObject({ state: "unknown", actions: [] });
  approval = true;
  expect(await inspect()).toMatchObject({ state: "waiting", actions: ["track", "stop"] });
});

it("revokes tracking when the connection is renewed even between polls", async () => {
  const { handle, inspect, deliver, env } = fixture();
  const token = (await inspect())!.token;
  expect((await handle({ ...input, token, action: "track" }))?.tracking).toBe(true);
  invalidateLocalConnection("codex");
  env.state = "failed";
  await vi.advanceTimersByTimeAsync(30000);
  expect(deliver).not.toHaveBeenCalled();
  expect((await inspect())?.tracking).toBe(false);
});

it("does not attach a late confirmation to another turn", async () => {
  const { watch, env, inspect } = fixture();
  expect(await watch(target, true, new AbortController().signal, async () => { env.turn = "next"; return true; })).toBe(false);
  expect((await inspect())?.tracking).toBe(false);
});

it("detects newly visible saved sessions after a paged baseline, without reading bodies", async () => {
  const { watch, apps, deliver } = fixture();
  let added = false;
  apps.conversations = async query => {
    expect(query.action).toBe("list");
    return reply({ profileKey: "a", threads: query.cursor ? [{ id: "old" }] : [{ id: "alpha" }, ...(added ? [{ id: "new" }] : [])], nextCursor: query.cursor ? null : "next" });
  };
  const source = { ...target, sessionId: undefined };
  expect(await watch(source, true, new AbortController().signal, async () => true)).toBe(true);
  expect(deliver).not.toHaveBeenCalled();
  added = true;
  await vi.advanceTimersByTimeAsync(121000);
  expect(deliver).toHaveBeenCalledOnce();
  expect(deliver.mock.calls[0].slice(1)).toEqual(["discovered", 1]);
});

it("keeps desktop history without verified live evidence unconfirmed", async () => {
  const { apps } = fixture();
  apps.control = async () => reply({ source: "saved-history", profileKey: "a", thread: { id: "alpha", cwd: file, status: "active", latestTurn: { id: "turn", status: "unknown" } } });
  expect(await observeCoding(apps, {}, parent, { ...target, application: "codex-desktop" }, new AbortController().signal)).toMatchObject({ state: "unknown", controllable: false });
});
