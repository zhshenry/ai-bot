import { expect, it, vi } from "vitest";
import { realpathSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createCodingJobs } from "./coding-jobs.ts";
import { codexEvidence, forgetCodexEvidence } from "./codex-capabilities.ts";
import type { NativeCliApps } from "./native-cli-apps.ts";
import type { SendTurnInput, SteerOutcome } from "./contracts.ts";

const application = "trae-cn";
const project = process.cwd();
const input = { application, projectPath: project, task: "Check fixture" };
const signal = new AbortController().signal;
const accept = async () => true;

function setup(steer?: (text: string) => Promise<SteerOutcome>, projectPath = project) {
  const deliver = vi.fn();
  let resolve!: (value: { ok: boolean; text: string }) => void, reject!: (reason: Error) => void;
  const wait = new Promise<{ ok: boolean; text: string }>((done, fail) => { resolve = done; reject = fail; });
  const parent: SendTurnInput = { botId: "one", threadId: "caller", text: "" };
  const run = vi.fn<NativeCliApps["run"]>(async (_app, task, turn, signal) => {
    turn.onNativeExecution!("native-1", steer);
    if (task !== input.task) return { ok: true, text: task };
    signal.addEventListener("abort", () => reject(new Error("cancelled")), { once: true });
    return wait;
  });
  const conversations = vi.fn().mockResolvedValue({ ok: true, boundCwd: project });
  const manager = createCodingJobs({ apps: { run, conversations, list: () => [] }, deliver, parent: () => parent });
  const jobs = manager.forThread("one", "caller");
  const { jobId } = JSON.parse(jobs.start({ ...input, projectPath }, () => true).text);
  const command = (action: string, approve = accept) =>
    jobs.command({ application, jobId, action, ...(action === "job_append" ? { message: "Followup" } : {}) }, signal, approve);
  const finish = async (ok = true) => {
    resolve({ ok, text: "fixture" });
    await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce());
  };
  return { command, jobs, manager, run, conversations, parent, deliver, finish, jobId };
}

it("reports an archived Codex background resume as unsent on the original receipt", async () => {
  const onReceipt = vi.fn(), deliver = vi.fn();
  const manager = createCodingJobs({
    apps: { list: () => [], run: async (_app, _task, turn) => {
      turn.onCodexDispatch?.("archived");
      return { ok: false, text: "archived" };
    } },
    deliver, parent: () => ({ botId: "one", threadId: "caller", text: "" }),
  });
  try {
    manager.forThread("one", "caller").start({ ...input, application: "codex-desktop", threadId: "old", onReceipt }, () => true);
    await vi.waitFor(() => expect(deliver).toHaveBeenCalledOnce());
    expect(onReceipt.mock.calls).toEqual([[{ status: "unsent", reason: "archived", sessionId: "old" }]]);
  } finally { manager.dispose(); }
});

it("limits desktop task previews to the starting account, Bot and chat", () => {
  const application = "codex-desktop";
  const parent = { botId: "one", threadId: "caller", text: "" };
  let account = "first", local = true, model = "original";
  const current = () => codexEvidence(parent.botId, application, ["same-home", account], model);
  const manager = createCodingJobs({
    apps: { list: () => [], run: async () => ({ ok: true, text: "fixture" }), codexEvidence: current },
    deliver: vi.fn(), parent: () => local ? parent : undefined,
  });
  try {
    const jobs = manager.forThread("one", "caller");
    expect(jobs.start({ ...input, application }, () => true).ok).toBe(true);
    const { sourceKey, scope } = current();
    expect(jobs.active([application], sourceKey)).toHaveLength(1);
    expect(manager.forThread("two", "caller").active([application], sourceKey)).toEqual([]);
    expect(manager.forThread("one", "other").active([application], sourceKey)).toEqual([]);
    forgetCodexEvidence(parent.botId);
    expect(current().scope).not.toBe(scope);
    expect(jobs.active([application], current().sourceKey)).toHaveLength(1);
    model = "another";
    expect(jobs.active([application], current().sourceKey)).toHaveLength(1);
    account = "second";
    expect(jobs.active([application], current().sourceKey)).toEqual([]);
    expect(jobs.active([application])).toHaveLength(1);
    local = false;
    expect(jobs.active([application], sourceKey)).toEqual([]);
  } finally { manager.dispose(); forgetCodexEvidence(parent.botId); }
});

it("normalizes new projects before reserving, reporting and resuming one background slot", async () => {
  const f = setup(undefined, project + "/.");
  expect(f.jobs.active([application])[0].project).toBe(realpathSync(project));
  expect(f.run.mock.calls[0][7]).toMatchObject({ create: true, projectPath: realpathSync(project) });
  expect(f.jobs.start(input, () => true).ok).toBe(false);
  expect(f.jobs.start({ ...input, threadId: "other", projectPath: project + "/." }, () => true).ok).toBe(false);
  if (process.platform === "win32") expect(f.jobs.start({ ...input, projectPath: project.toUpperCase() }, () => true).ok).toBe(false);
  expect(f.jobs.start({ ...input, projectPath: project + "/./." }, () => true).ok).toBe(false);
  expect(f.run).toHaveBeenCalledOnce();
  expect((await f.command("job_append")).ok).toBe(true);
  await f.finish();
  expect(f.run.mock.calls[1][7]).toMatchObject({ threadId: "native-1", boundCwd: realpathSync(project) });
});

it("rejects relative, nonexistent and file paths before creating a new job", async () => {
  const f = setup();
  await f.finish();
  const file = fileURLToPath(import.meta.url);
  for (const projectPath of [".", file, file + "/missing"]) {
    expect(f.jobs.start({ ...input, projectPath }, () => true).ok).toBe(false);
  }
  expect(f.run).toHaveBeenCalledOnce();
});

it("never rebinds a queued instruction to a different session reported by the adapter", async () => {
  const f = setup();
  expect((await f.command("job_append")).ok).toBe(true);
  f.run.mock.calls[0][2].onNativeExecution!("other");
  await f.finish();
  expect(f.run).toHaveBeenCalledOnce();
  expect(f.conversations).not.toHaveBeenCalled();
  expect(JSON.parse((await f.command("jobs")).text).jobs[0]).toMatchObject({
    sessionId: "native-1", status: "unverified", reason: "queued-instruction-not-sent",
  });
});

it("queues one authorized instruction on the exact source only after success", async () => {
  const f = setup();
  expect(f.jobs.start(input, () => true).ok).toBe(false);
  expect(f.jobs.active([])).toEqual([]);
  expect(f.jobs.active([application])).toMatchObject([{ status: "running", sessionId: "native-1" }]);
  expect(f.jobs.active([application])).toMatchObject([{ actions: ["jobs", "job_stop", "job_append"], appendMode: "queue-after-success" }]);
  expect((await f.command("job_append")).text).toContain("queued");
  expect(f.jobs.active([application])).toMatchObject([{ actions: ["jobs", "job_stop"], queued: true }]);
  expect(f.jobs.active([application])[0]).not.toHaveProperty("appendMode");
  expect((await f.command("job_append")).ok).toBe(false);
  expect(f.run).toHaveBeenCalledOnce();
  await f.finish();
  expect(f.run).toHaveBeenCalledTimes(2);
  expect(f.jobs.active([application])).toEqual([]);
  expect(f.run.mock.calls[1][7]).toMatchObject({ threadId: "native-1", boundCwd: project });
  expect((await f.command("jobs")).text).toContain("Followup");
  expect(JSON.parse((await f.command("jobs")).text).jobs[0].actions).toEqual(["jobs"]);
  expect(f.deliver).toHaveBeenCalledWith(expect.objectContaining({ sessionId: "native-1" }), "completed");
});

it("offers the current source and job only, with no concurrent action during approval", async () => {
  const steer = vi.fn(async () => "steered" as const);
  const f = setup(steer);
  expect(f.jobs.active([application])).toMatchObject([{ appendMode: "steer" }]);
  const response = await f.command("job_append", async () => {
    expect(f.jobs.active([application])).toMatchObject([{ actions: ["jobs"] }]);
    expect((await f.command("job_stop")).ok).toBe(false);
    return true;
  });
  expect(JSON.parse(response.text)).toMatchObject({ application, jobId: f.jobId, sessionId: "native-1", status: "steered" });
  expect(steer).toHaveBeenCalledOnce();
  await f.finish();
});

it("omits unavailable actions until a session starts and requires a continuation channel for queueing", async () => {
  let started!: NonNullable<SendTurnInput["onNativeExecution"]>;
  const run = vi.fn<NativeCliApps["run"]>(async (_app, _task, turn, signal) => {
    started = turn.onNativeExecution!;
    return new Promise(resolve => signal.addEventListener("abort", () => resolve({ ok: false, text: "" })));
  });
  const manager = createCodingJobs({ apps: { run, list: () => [] }, deliver: vi.fn(), parent: () => ({ botId: "one", threadId: "caller", text: "" }) });
  const jobs = manager.forThread("one", "caller");
  const accepted = JSON.parse(jobs.start(input, () => true).text);
  expect(accepted.actions).toEqual(["jobs", "job_stop"]);
  started("session");
  expect(jobs.active([application])).toMatchObject([{ sessionId: "session", actions: ["jobs", "job_stop"] }]);
  const approve = vi.fn(accept);
  expect((await jobs.command({ application, action: "job_append", message: "Followup", jobId: accepted.jobId }, signal, approve)).ok).toBe(false);
  expect(approve).not.toHaveBeenCalled();
  manager.dispose();
});

it("keeps jobs scoped to chat and Bot, discards the queue on failed execution", async () => {
  const f = setup();
  for (const [bot, thread] of [["one", "other"], ["other", "caller"]]) {
    const other = f.manager.forThread(bot, thread);
    expect(other.hasJobs()).toBe(false);
    expect((await other.command({ application, jobId: f.jobId, action: "job_stop" }, signal, accept)).ok).toBe(false);
  }
  await f.command("job_append");
  await f.finish(false);
  expect(f.run).toHaveBeenCalledOnce();
  expect((await f.command("jobs")).text).toContain("queued-instruction-not-sent");
});

it("revokes control during confirmation without calling steer or sending a late notification", async () => {
  const steer = vi.fn(async () => "steered" as const);
  const f = setup(steer);
  expect((await f.command("job_append", async () => { f.manager.invalidate(application); return true; })).ok).toBe(false);
  expect(steer).not.toHaveBeenCalled();
  expect(f.run.mock.calls[0][3].aborted).toBe(true);
  expect(f.jobs.hasJobs()).toBe(false);
  expect(f.deliver).not.toHaveBeenCalled();
});

it("does not retry ambiguous steering as a queued message", async () => {
  const steer = vi.fn(async () => "indeterminate" as const);
  const f = setup(steer);
  expect((await f.command("job_append", async () => false)).ok).toBe(false);
  expect((await f.command("job_append")).text).toContain("indeterminate");
  const uncertain = JSON.parse((await f.command("jobs")).text).jobs[0];
  expect(uncertain).toMatchObject({ reason: "append-unverified", actions: ["jobs", "job_stop"] });
  expect(uncertain.instruction).toMatch(/do not (resend|retry)/i);
  const approve = vi.fn(accept);
  expect((await f.command("job_append", approve)).ok).toBe(false);
  expect(approve).not.toHaveBeenCalled();
  expect(steer).toHaveBeenCalledOnce();
  await f.finish();
  expect(f.deliver).toHaveBeenCalledWith(expect.anything(), "unverified");
  expect(f.run).toHaveBeenCalledOnce();
});

it("does not act on a cancelled confirmation or a changed native session", async () => {
  const steer = vi.fn(async () => "steered" as const);
  const f = setup(steer);
  const cancel = new AbortController();
  const response = await f.jobs.command({ application, jobId: f.jobId, action: "job_stop" }, cancel.signal, async () => {
    cancel.abort();
    return true;
  });
  expect(response.ok).toBe(false);
  expect(f.run.mock.calls[0][3].aborted).toBe(false);
  expect((await f.command("job_append", async () => {
    f.run.mock.calls[0][2].onNativeExecution!("different", steer);
    return true;
  })).ok).toBe(false);
  expect(steer).not.toHaveBeenCalled();
  await f.finish();
});

it("returns an uncertain receipt if the native channel fails synchronously, without queueing a retry", async () => {
  const f = setup(() => { throw new Error("private"); });
  const response = await f.command("job_append");
  expect(response.ok).toBe(false);
  expect(JSON.parse(response.text)).toMatchObject({ application, jobId: f.jobId, status: "indeterminate", actions: ["jobs"] });
  expect(response.text).not.toContain("private");
  expect(f.jobs.active([application])).toMatchObject([{ reason: "append-unverified", actions: ["jobs", "job_stop"] }]);
  expect((await f.command("job_stop")).ok).toBe(true);
  await f.finish();
  expect(f.run).toHaveBeenCalledOnce();
});

it("checks current control permission, requests interruption and does not claim a verified stop on signal alone", async () => {
  const f = setup();
  f.parent.toolScope = { deny: ["native:coding_session_control"] };
  expect((await f.command("job_stop")).ok).toBe(false);
  expect(f.run.mock.calls[0][3].aborted).toBe(false);
  f.parent.toolScope = undefined;
  const stopped = JSON.parse((await f.command("job_stop")).text);
  expect(stopped).toMatchObject({ status: "stop-requested", application, jobId: f.jobId, sessionId: "native-1", actions: ["jobs"] });
  expect(f.run.mock.calls[0][3].aborted).toBe(true);
  await vi.waitFor(() => expect(f.deliver).toHaveBeenCalledWith(expect.anything(), "unverified"));
});
