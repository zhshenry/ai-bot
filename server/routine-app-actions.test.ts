import { mkdtempSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { RoutineAppActions } from "./routine-app-actions.ts";
import { VaultStore } from "./vault-store.ts";
import { RoutineManager, type RoutineInput } from "./routines.ts";
import { RoutineRequestService, type RoutineRequestMessage, type RoutineRequestOptionCard } from "./routine-requests.ts";
import type { WorkBuddyCheckin } from "../shared/workbuddy.ts";
import type { RoutineAppAction } from "../shared/routine-app-action.ts";
import type { RoutineRun } from "./routines.ts";

const cleanups: Array<() => void> = [];
afterEach(() => { for (const cleanup of cleanups.splice(0).reverse()) cleanup(); });
function fixture(botReady = false) {
  const directory = mkdtempSync(join(tmpdir(), "aibot-action-")); cleanups.push(() => rmSync(directory, { recursive: true, force: true }));
  const target: RoutineAppAction = { kind: "app-checkin", connectionId: "workbuddy-desktop", accountRef: "a".repeat(64), accountName: "Fixture", connectionRevision: "00000000-0000-4000-8000-000000000001", hostRef: "fixture-host" };
  let now = Date.parse("2026-12-09T01:00:00Z"), claimed = false;
  let allowed = true, period = "2026-12-09", beforeRead: (() => Promise<void>) | undefined;
  const connection = {
    serves: () => true,
    actionTarget: () => ({ ...target }),
    checkin: vi.fn(async (expected: string | undefined, _signal: AbortSignal, assert: () => void): Promise<WorkBuddyCheckin> => {
      if (beforeRead) await beforeRead(); assert();
      if (expected) claimed = true;
      return { account: "fixture", period, status: claimed ? "claimed" : "ready", claimedThisRequest: expected !== undefined, reward: 100 };
    }),
  };
  const actions = new RoutineAppActions({ dataDir: directory, vault: new VaultStore({ dataDir: directory }), connection: () => connection, bot: id => allowed ? { id } : { id, mcpServers: [] } });
  const startTurn = vi.fn(), prepareRun = vi.fn(), finished = vi.fn();
  const manager = new RoutineManager({
    file: join(directory, "routines.json"), now: () => now,
    botState: () => botReady ? "ready" : "missing", appActionBotState: () => "ready", createTask: () => ({ threadId: crypto.randomUUID() }), startTurn,
    capSkip: () => ({ behind: "cap", resetsAt: Date.now() + 100000, words: () => ({ text: "Model cap", codes: {} }) }), capText: () => "Model cap", prepareRun,
    authorizeAppAction: routine => actions.authorize(routine), executeAppAction: (run, current, signal, checkpoint) => actions.execute(run, current, signal, checkpoint), appActionFinished: finished,
  });
  cleanups.push(() => manager.close());
  const input = (): RoutineInput => ({ name: "Check-in", prompt: "Claim once and record the actual result.", botId: "bot", appAction: actions.prepare("bot"), schedule: { type: "once", at: Date.parse("2026-12-09T02:00:00Z") } });
  const create = () => manager.create(input(), { appActionConfirmed: true, requestId: crypto.randomUUID(), messageId: "message", botId: "bot", threadId: "source", action: "create", fingerprintVersion: 1, fingerprint: "f".repeat(64) });
  return { actions, manager, create, input, target, connection, startTurn, prepareRun, finished, directory, at: (value: number) => { now = value; }, deny: () => { allowed = false; }, changePeriod: (value: string) => { period = value; }, pauseReads: (callback: () => Promise<void>) => { beforeRead = callback; } };
}

test("a raw create cannot grant itself automatic application authority", () => {
  const f = fixture(); expect(() => f.manager.create(f.input())).toThrow(/Confirm/); expect(f.manager.listRoutines()).toHaveLength(0);
});

test("only the matching Bot routine can use a Bot check-in grant", () => {
  const f = fixture(), fixed = f.create();
  const routine = { ...fixed, appAction: f.actions.prepare(fixed.botId, "bot-checkin") };
  routine.appAction = f.actions.authorize(routine);
  const run = { botId: routine.botId, routineId: routine.id, runOn: "maus", target: "bot", appAction: routine.appAction } as RoutineRun;
  expect(f.actions.allowsBotRun(run, routine)).toBe(true);
  expect(f.actions.allowsBotRun({ ...run, routineId: "other-routine" }, routine)).toBe(false);
  expect(f.actions.allowsBotRun({ ...run, botId: "other-bot" }, routine)).toBe(false);
  expect(f.actions.allowsBotRun({ ...run, appAction: fixed.appAction }, fixed)).toBe(false);
  const retyped = { ...fixed.appAction!, kind: "bot-checkin" as const };
  expect(f.actions.allowsBotRun({ ...run, appAction: retyped }, { ...routine, appAction: retyped })).toBe(false);
  expect(f.actions.allowsBotRun(run, { ...routine, appAction: { ...routine.appAction, authorization: undefined } })).toBe(false);
  f.target.accountRef = "c".repeat(64);
  expect(f.actions.allowsBotRun(run, routine)).toBe(false);
});

test("changing a granted time rule needs confirmation, and stored key ordering cannot change authority", async () => {
  const f = fixture(), routine = f.create();
  expect(() => f.manager.update(routine.id, { schedule: { type: "once", at: Date.parse("2026-12-10T02:00:00Z") } })).toThrow(/Confirm/);
  const run = { id: "run", botId: "bot", appAction: routine.appAction } as Parameters<typeof f.actions.execute>[0];
  const reloaded = { ...routine, schedule: { at: Date.parse("2026-12-09T02:00:00Z"), type: "once" as const } };
  expect((await f.actions.execute(run, () => reloaded, new AbortController().signal, () => {})).status).toBe("succeeded");
  f.connection.checkin.mockClear(); reloaded.schedule.at++;
  expect((await f.actions.execute(run, () => reloaded, new AbortController().signal, () => {})).status).toBe("blocked");
  expect(f.connection.checkin).not.toHaveBeenCalled();
});

test("a scheduled one-shot action runs after the scheduler consumes its only occurrence", async () => {
  const f = fixture(), routine = f.create(); f.at(Date.parse("2026-12-09T02:00:00Z"));
  await f.manager.tick(); await vi.waitFor(() => expect(f.finished).toHaveBeenCalledOnce());
  expect(f.manager.listRoutines()[0].enabled).toBe(false);
  expect(f.manager.listRuns().find(run => run.routineId === routine.id)).toMatchObject({ status: "completed", triggerSource: "schedule", actionResult: { status: "succeeded" } });
});

test("revoking an application grant preserves history and rejects a captured authorization", async () => {
  const f = fixture(), routine = f.create(), captured = { ...routine.appAction! };
  expect(f.manager.revokeAppAuthorization(routine.id)).toMatchObject({ enabled: false, appAction: { kind: "app-checkin" } });
  expect(f.manager.listRoutines()[0].appAction?.authorization).toBeUndefined();
  expect(() => f.manager.update(routine.id, { enabled: true })).toThrow(/Confirm.*again/);
  const value = await f.actions.execute({ id: "old-run", botId: "bot", appAction: captured } as Parameters<typeof f.actions.execute>[0], () => f.manager.listRoutines()[0], new AbortController().signal, () => {});
  expect(value.status).toBe("blocked"); expect(f.connection.checkin).not.toHaveBeenCalled();
});

test("a claim receipt without a matching status readback stays unknown and is not retried", async () => {
  const f = fixture(), routine = f.create();
  f.connection.checkin.mockImplementation(async expected => ({ account: "fixture", period: "2026-12-09", status: expected ? "claimed" : "ready", claimedThisRequest: !!expected, reward: 100 }));
  const value = await f.actions.execute({ id: "run", botId: "bot", appAction: routine.appAction } as Parameters<typeof f.actions.execute>[0], () => routine, new AbortController().signal, () => {});
  expect(value).toMatchObject({ status: "unknown", claimedThisRun: false, reason: "claim-readback-unverified" });
  expect(f.connection.checkin.mock.calls.filter(row => row[0])).toHaveLength(1);
});

test("the queue runs the signed application action without model readiness, model caps, or a computer", async () => {
  const f = fixture(), routine = f.create(); const run = f.manager.runNow(routine.id)!;
  await f.manager.tick(); await vi.waitFor(() => expect(f.finished).toHaveBeenCalledOnce());
  const completed = f.manager.listRuns().find(value => value.id === run.id)!;
  expect(completed).toMatchObject({ status: "completed", cost: 0, triggerSource: "manual", actionResult: { status: "succeeded", modelTokens: 0, claimedThisRun: true, period: "2026-12-09" } });
  expect(f.startTurn).not.toHaveBeenCalled(); expect(f.prepareRun).not.toHaveBeenCalled();
  const saved = JSON.parse(readFileSync(join(f.directory, "routines.json"), "utf8")); expect(saved.runs.find((value: { id: string }) => value.id === run.id).actionResult.period).toBe("2026-12-09");
});

test.each(["account", "host", "permission", "signature"])("a changed %s blocks the action before submitting", async change => {
  const f = fixture(), routine = f.create();
  if (change === "account") f.target.accountRef = "b".repeat(64);
  if (change === "host") f.target.hostRef = "other-host";
  if (change === "permission") f.deny();
  if (change === "signature") routine.appAction!.authorization = "0".repeat(64);
  const run = { id: "run", botId: "bot", appAction: routine.appAction } as Parameters<typeof f.actions.execute>[0];
  const value = await f.actions.execute(run, () => routine, new AbortController().signal, () => {});
  expect(value.status).toBe("blocked"); expect(f.connection.checkin).not.toHaveBeenCalled();
});

test("pausing while status is being read prevents the subsequent claim", async () => {
  const f = fixture(), routine = f.create(); let release!: () => void;
  f.pauseReads(() => new Promise<void>(resolve => { release = resolve; }));
  const run = f.manager.runNow(routine.id)!; await f.manager.tick(); await vi.waitFor(() => expect(release).toBeTypeOf("function"));
  f.manager.update(routine.id, { enabled: false }); release();
  await vi.waitFor(() => expect(f.finished).toHaveBeenCalledOnce());
  expect(f.connection.checkin.mock.calls.every(call => call[0] === undefined)).toBe(true);
  expect(f.manager.listRuns().find(value => value.id === run.id)?.actionResult?.claimedThisRun).toBe(false);
});

test("a checkpoint storage failure prevents POST, and a restored original period is not rolled into a new claim", async () => {
  const f = fixture(), routine = f.create(), base = { id: "run", botId: "bot", appAction: routine.appAction } as Parameters<typeof f.actions.execute>[0];
  const blocked = await f.actions.execute(base, () => routine, new AbortController().signal, () => { throw new Error("storage"); });
  expect(blocked.claimedThisRun).toBe(false); expect(f.connection.checkin).toHaveBeenCalledOnce();
  f.connection.checkin.mockClear(); f.changePeriod("2026-12-10");
  const value = await f.actions.execute({ ...base, actionResult: { ...blocked, period: "2026-12-09" } }, () => routine, new AbortController().signal, () => {});
  expect(value).toMatchObject({ status: "blocked", period: "2026-12-09", reason: "original-period-ended" }); expect(f.connection.checkin).toHaveBeenCalledOnce();
});

test("Full creates a pending account-specific grant card; confirmation rechecks the connection", async () => {
  const f = fixture(), messages: RoutineRequestMessage[] = [];
  const store = {
    messagesFor: () => messages,
    appendMessage: (_thread: string, value: { card: RoutineRequestOptionCard }) => { const message = { id: crypto.randomUUID(), card: value.card }; messages.push(message); return message; },
    patchMessage: (_thread: string, id: string, patch: { card: RoutineRequestOptionCard }) => { const message = messages.find(value => value.id === id)!; Object.assign(message, patch); return message; },
  };
  const service = new RoutineRequestService({ store, routines: f.manager, now: () => Date.parse("2026-12-09T01:00:00Z"), prepareAppAction: id => f.actions.prepare(id) });
  const proposal = await service.submit({ botId: "bot", threadId: "source", proposal: { action: "create", routine: { name: "Daily check-in", instructions: "Claim WorkBuddy once.", schedule: { type: "weekly", time: "10:00", weekdays: ["monday"] }, appAction: { kind: "app-checkin", connectionId: "workbuddy-desktop" } } } });
  expect(proposal.state).toBe("confirmation-required"); expect(f.manager.listRoutines()).toHaveLength(0);
  expect(messages[0].card?.subtitle).toContain("Fixture");
  f.target.connectionRevision = "00000000-0000-4000-8000-000000000002";
  const answer = service.resolve({ botId: "bot", threadId: "source", requestId: proposal.requestId, behavior: "allow" });
  expect(answer.state).toBe("invalid"); expect(f.manager.listRoutines()).toHaveLength(0);
  const existing = f.create(), authorization = existing.appAction!.authorization;
  const changed = await service.submit({ botId: "bot", threadId: "source", proposal: { action: "update", routineId: existing.id, changes: { schedule: { type: "weekly", time: "11:00", weekdays: ["monday"] } } } });
  expect(changed.state).toBe("confirmation-required"); expect(f.manager.listRoutines()[0].schedule.type).toBe("once");
  expect(service.resolve({ botId: "bot", threadId: "source", requestId: changed.requestId, behavior: "allow" }).state).toBe("applied");
  expect(f.manager.listRoutines()[0].schedule).toMatchObject({ type: "daily", time: "11:00" });
  expect(f.manager.listRoutines()[0].appAction!.authorization).not.toBe(authorization);
});

function conversationFixture() {
  const f = fixture(true), messages: RoutineRequestMessage[] = [];
  const service = new RoutineRequestService({
    store: {
      messagesFor: () => messages,
      appendMessage: (_thread, value) => { const message = { id: crypto.randomUUID(), card: value.card }; messages.push(message); return message; },
      patchMessage: (_thread, id, patch) => { const message = messages.find(value => value.id === id)!; Object.assign(message, patch); return message; },
    },
    routines: f.manager, now: () => Date.parse("2026-12-09T01:00:00Z"),
    prepareAppAction: (id, _thread, kind) => f.actions.prepare(id, kind),
  });
  const proposal = { action: "create", routine: { name: "WorkBuddy 签到", instructions: "通过连接器领取 WorkBuddy 签到奖励，保留 CSV。", schedule: { type: "weekly", time: "10:00", weekdays: ["monday"] } } };
  return { ...f, service, messages, proposal };
}

test("direct conversation saves the account-specific Bot grant despite an omitted action parameter", async () => {
  const f = conversationFixture();
  const result = await f.service.submit({ botId: "bot", threadId: "source", proposal: f.proposal, userRequest: "每天10点帮我签到，保留 CSV。" });
  expect(result.state).toBe("applied");
  expect(f.manager.listRoutines()).toMatchObject([{ appAction: { kind: "bot-checkin", authorization: expect.stringMatching(/^[a-f0-9]{64}$/) } }]);
  expect(f.messages[0].card).toMatchObject({ autoApplied: true, answered: "allow", options: [] });
  expect(f.connection.checkin).not.toHaveBeenCalled();
});

test.each([undefined, "每天10点提醒我去 WorkBuddy 签到。", "解释一下每天自动签到的方法。"])("an unproven or read-only request never acquires a claim grant: %s", async userRequest => {
  const f = conversationFixture();
  await f.service.submit({ botId: "bot", threadId: "source", proposal: f.proposal, userRequest });
  expect(f.manager.listRoutines()[0].appAction).toBeUndefined();
  expect(f.connection.checkin).not.toHaveBeenCalled();
});

test("upgrading an ordinary existing schedule keeps its identity and can undo the claim grant", async () => {
  const f = conversationFixture();
  const original = f.manager.create({ name: "WorkBuddy 鸡亲自签", prompt: "通过连接器领取 WorkBuddy 签到奖励。", botId: "bot", schedule: { type: "daily", time: "10:00", weekdays: [1] }, resultMode: "silent" });
  const result = await f.service.submit({ botId: "bot", threadId: "source", proposal: f.proposal, userRequest: "每天十点帮我签到，保留 CSV。" });
  expect(result.state).toBe("applied");
  expect(f.manager.listRoutines()).toMatchObject([{ id: original.id, name: original.name, resultMode: "silent", appAction: { kind: "bot-checkin" } }]);
  expect(f.service.undo({ botId: "bot", threadId: "source", requestId: result.requestId })).toMatchObject({ state: "undone" });
  expect(f.manager.listRoutines()[0]).toMatchObject({ id: original.id, prompt: original.prompt, resultMode: "silent" });
  expect(f.manager.listRoutines()[0].appAction).toBeUndefined();
});

test("undo restores a prior fixed check-in only for its original account and schedule", async () => {
  const f = conversationFixture(), original = f.create();
  const result = await f.service.submit({ botId: "bot", threadId: "source", proposal: f.proposal, userRequest: "每天十点帮我签到，保留 CSV。" });
  expect(result.state).toBe("applied");
  expect(f.manager.listRoutines()[0].appAction?.kind).toBe("bot-checkin");
  expect(f.service.undo({ botId: "bot", threadId: "source", requestId: result.requestId })).toMatchObject({ state: "undone" });
  expect(f.manager.listRoutines()[0]).toMatchObject({ id: original.id, appAction: original.appAction, schedule: original.schedule });
});

test("a stopped direct request cannot save automatic check-in authority", async () => {
  const f = conversationFixture();
  await expect(f.service.submit({ botId: "bot", threadId: "source", proposal: f.proposal, userRequest: "每天十点帮我签到。", canCommit: () => false })).rejects.toMatchObject({ status: 401 });
  expect(f.manager.listRoutines()).toHaveLength(0);
  expect(f.connection.checkin).not.toHaveBeenCalled();
});

test("concurrent direct requests with different wording keep a single WorkBuddy check-in", async () => {
  const f = conversationFixture();
  const second = { ...f.proposal, routine: { ...f.proposal.routine, instructions: "通过 WorkBuddy 连接器先查状态，再领取签到奖励，保留 CSV。" } };
  const results = await Promise.allSettled([f.proposal, second].map(proposal => f.service.submit({ botId: "bot", threadId: "source", proposal, userRequest: "每天十点帮我签到，保留 CSV。" })));
  expect(results.filter(result => result.status === "fulfilled")).toHaveLength(1);
  expect(f.manager.listRoutines()).toHaveLength(1);
  expect(f.connection.checkin).not.toHaveBeenCalled();
});
