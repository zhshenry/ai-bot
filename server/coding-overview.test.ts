import { afterEach, expect, test, vi } from "vitest";
import { codingOverview } from "./coding-overview.ts";
import type { NativeCliApps } from "./native-cli-apps.ts";
import type { SendTurnInput } from "./contracts.ts";

const reply = (data: unknown) => ({ ok: true, text: JSON.stringify(data) });
function fixture(...ids: string[]) {
  const parent: SendTurnInput = { botId: "bot", threadId: "thread", text: "overview", toolScope: { deny: ["native:run_cli", "native:coding_session_control"] } };
  const revoked = new Set<string>();
  const captureSource = vi.fn((id: string) => () => !revoked.has(id));
  const control = vi.fn<NonNullable<NativeCliApps["control"]>>(async query => reply(query.application === "claude" ? { jobs: [] } : { sessions: [] }));
  const conversations = vi.fn<NonNullable<NativeCliApps["conversations"]>>(async () => reply({ threads: [] }));
  const abort = new AbortController();
  const apps: NativeCliApps = { list: () => ids.map(id => ({ id, name: id })), captureSource, control, conversations, run: vi.fn() };
  const read = (application = "all", allowed = ids) => codingOverview(apps, parent, abort.signal, application, allowed);
  const data = async (application?: string, allowed?: string[]) => {
    const result = await read(application, allowed);
    expect(result.ok).toBe(true);
    return JSON.parse(result.text);
  };
  return { apps, parent, revoked, abort, captureSource, control, conversations, read, data };
}
afterEach(() => vi.useRealTimers());

test("rejects guests, missing Bot identity, denied aliases, disconnected sources and unapproved applications before requests", async () => {
  const f = fixture("codex", "claude", "workbuddy-desktop");
  f.parent.guestConfined = true;
  expect((await f.read()).ok).toBe(false);
  f.parent.guestConfined = false;
  f.parent.botId = undefined;
  expect((await f.read()).ok).toBe(false);
  f.parent.botId = "bot";
  for (const name of ["coding_threads", "codex_threads"]) {
    f.parent.toolScope = { deny: ["native:" + name] };
    expect((await f.read("codex")).ok).toBe(false);
  }
  f.parent.toolScope = undefined;
  expect((await f.read("codex", ["claude"])).ok).toBe(false);
  expect((await f.read("codex-desktop", ["codex-desktop"])).ok).toBe(false);
  expect((await f.read("workbuddy-desktop")).ok).toBe(false);
  expect(f.captureSource).not.toHaveBeenCalled();
  f.apps.captureSource = () => undefined;
  expect((await f.read()).ok).toBe(false);
  expect(f.conversations).not.toHaveBeenCalled();
  expect(f.control).not.toHaveBeenCalled();
});

test("discovers saved desktop sessions by project without opening, binding or trusting saved activity", async () => {
  const f = fixture("codex-desktop", "codex");
  f.conversations.mockResolvedValue(reply({ threads: [
    { id: "one", title: "Login", cwd: "C:/one", updatedAt: 20, status: "running", latestTurn: { id: "turn", status: "completed", completedAt: 18 }, activityHints: ["private"] },
    { id: "two", title: "Login", cwd: "C:/two", updatedAt: 12, status: "idle", latestTurn: { status: "unavailable" }, messages: ["private"] },
  ], nextCursor: "next", turns: ["private"] }));
  const data = await f.data("codex-desktop");
  expect(f.captureSource.mock.calls).toEqual([["codex-desktop"]]);
  expect(f.conversations).toHaveBeenCalledWith({ application: "codex-desktop", action: "list", limit: 20, overview: true }, f.parent, expect.any(AbortSignal), true);
  expect(f.control).not.toHaveBeenCalled();
  expect(f.apps.run).not.toHaveBeenCalled();
  expect(data.verdict).toBe("incomplete");
  expect(data.totals).toBeNull();
  expect(data.sources[0]).toMatchObject({ counts: { running: 0, unknown: 2 }, cursors: { history: "next" }, sessions: [
    { threadId: "one", project: "C:/one", updatedAt: 20, state: "unknown", latestTurn: { id: "turn", status: "completed" } },
    { threadId: "two", project: "C:/two", state: "unknown" },
  ] });
  expect(data.sources[0].gaps).toContain("history:missing-latest-turn");
  expect(JSON.stringify(data)).not.toContain("private");
});

test("merges only verified same-execution observations and keeps both selectable sources", async () => {
  const f = fixture("codex", "codex-desktop", "claude");
  f.parent.toolScope = { allow: ["native:codex_threads"] };
  const live = { id: "session", cwd: "C:/project", status: "active", activeFlags: ["waitingOnApproval"], executionKey: "internal-key", activeTurnId: "live-turn" };
  f.control.mockResolvedValue(reply({ sessions: [live], nextCursor: "more" }));
  f.conversations.mockImplementation(async query => reply({
    threads: [{ id: live.id, cwd: live.cwd, title: "Review", latestTurn: { id: "previous", status: "failed" } }],
    ...(query.application === "codex-desktop" ? { sharedRuntime: { scope: "matching-loaded-threads-only", sessions: [live] } } : {}),
  }));
  const result = await f.data();
  expect(f.control).toHaveBeenCalledWith({ application: "codex", action: "active_list", limit: 20 }, f.parent, expect.any(AbortSignal), expect.any(Function), true);
  expect(f.conversations).toHaveBeenCalledTimes(2);
  expect(result.totals).toMatchObject({ waitingForApproval: 1, running: 0 });
  expect(result.sources).toHaveLength(2);
  expect(result.sources[0].cursors.runtime).toBe("more");
  for (const source of result.sources) expect(source.sessions).toMatchObject([{ threadId: "session", activeTurnId: "live-turn", state: "waitingForApproval", latestTurn: { status: "failed" } }]);
  expect(JSON.stringify(result)).not.toContain("internal-key");
  f.control.mockResolvedValue(reply({ sessions: [{ ...live, executionKey: undefined }] }));
  expect((await f.data()).totals).toBeNull();
  f.control.mockResolvedValue(reply({ sessions: [{ ...live, cwd: "C:/other" }] }));
  expect((await f.data()).totals).toBeNull();
});

test("keeps native jobs and active sessions separate and omits control credentials and failure details", async () => {
  const f = fixture("claude", "cursor", "deepseek", "grok");
  f.control.mockImplementation(async query => {
    if (query.application === "claude") return reply({ jobs: [{ sessionId: "history", jobId: "job", jobKey: "private", name: "CLI", project: "/tmp", state: "working" }] });
    if (query.application === "cursor") return reply({ sessions: [{ threadId: "same", activity: "working", runtimeKey: "private" }] });
    if (query.application === "deepseek") throw Error("private");
    return reply({ sessions: [{ threadId: "same", activity: "waiting" }], unavailable: 1 });
  });
  const data = await f.data();
  expect(data.sources.map((row: { application: string }) => row.application)).toEqual(["claude", "cursor", "deepseek", "grok"]);
  expect(data.sources[0]).toMatchObject({ scope: "background-jobs-only", sessions: [{ threadId: "history", jobId: "job", state: "running" }] });
  expect(data.sources[1].counts.running).toBe(1);
  expect(data.sources[2].gaps).toContain("runtime:unavailable");
  expect(data.sources[3].counts.waiting).toBe(1);
  expect(data.totals).toBeNull();
  expect(data.verdict).toBe("incomplete");
  expect(JSON.stringify(data)).not.toContain("private");
  expect(f.control.mock.calls.map(([query]) => query.action)).toEqual(["background_list", "active_list", "active_list", "active_list"]);
});

test.each(["pi", "hermes"])("uses only existing %s read operations and keeps independent job evidence", async application => {
  const f = fixture(application);
  f.control.mockResolvedValue(reply({ sessions: [{ threadId: "one", status: "working" }, { threadId: "two", status: "waiting-user" }] }));
  const data = await f.data(application);
  expect(f.control.mock.calls[0][0]).toEqual({ application, action: "active_list" });
  expect(f.conversations.mock.calls[0][0]).toEqual({ application, action: "list", limit: 20 });
  expect(data.totals).toMatchObject({ running: 1, waitingForUser: 1 });
  expect(data.verdict).toBe("activeInQueriedSources");
});

test("bounds concurrency and time, keeps timely history and drops late and revoked results", async () => {
  vi.useFakeTimers();
  const f = fixture("codex", "grok", "claude");
  f.control.mockImplementationOnce(async () => new Promise(() => {})).mockImplementationOnce(async () => new Promise(() => {}));
  f.conversations.mockImplementation(async ({ application }) => reply({ threads: [{ id: application, title: application === "grok" ? "private" : "saved" }] }));
  const pending = f.data();
  await vi.advanceTimersByTimeAsync(7999);
  expect(f.control).toHaveBeenCalledTimes(2);
  f.revoked.add("grok");
  await vi.advanceTimersByTimeAsync(1);
  const data = await pending;
  expect(f.control).toHaveBeenCalledTimes(3);
  expect(f.control.mock.calls[0][2].aborted).toBe(true);
  expect(data.sources[0].gaps).toContain("runtime:timeout");
  expect(data.sources[0].sessions[0].title).toBe("saved");
  expect(data.coverage).toMatchObject({ complete: false, unavailableSources: 1 });
  expect(JSON.stringify(data)).not.toContain("private");
});

test("limits rows and never claims scoped idle on missing pages, malformed results or unverified jobs", async () => {
  const f = fixture("claude");
  f.control.mockResolvedValueOnce(reply({ jobs: Array.from({ length: 25 }, (_, i) => ({ sessionId: "s" + i, jobId: "j" + i, state: "done" })) }));
  const data = await f.data();
  expect(data.sources[0].sessions).toHaveLength(20);
  expect(data.sources[0].gaps).toContain("runtime:truncated");
  expect(data.verdict).toBe("incomplete");
  f.control.mockResolvedValueOnce(reply({ misreported: "idle" }));
  expect((await f.data()).verdict).toBe("incomplete");
  expect((await f.data()).verdict).toBe("idleInQueriedSources");
});

test("includes jobs from this chat without double counting or falsely declaring idle", async () => {
  const f = fixture("claude");
  f.parent.toolScope = undefined;
  const active = vi.fn(() => [{ application: "claude", status: "running", jobId: "job" }]);
  f.parent.codingJobs = { active } as unknown as SendTurnInput["codingJobs"];
  expect(await f.data()).toMatchObject({ managedJobs: [{ jobId: "job" }], verdict: "incomplete", totals: null });
  expect(active).toHaveBeenCalledWith(["claude"]);
});

test("links one job to the matching source, project and session without replacing native job evidence", async () => {
  const f = fixture("claude", "grok");
  f.parent.toolScope = undefined;
  const job = { application: "claude", status: "running", jobId: "managed", project: "C:/one", sessionId: "same" };
  const active = vi.fn(() => [job]);
  f.parent.codingJobs = { active } as unknown as SendTurnInput["codingJobs"];
  const native = { sessionId: "same", jobId: "native", project: job.project, state: "working" };
  f.control.mockImplementation(async query => reply(query.application === "claude"
    ? { jobs: [native, { ...native, project: "C:/other" }] } : { sessions: [native] }));
  const result = await f.data();
  expect(result.sources[0].sessions[0]).toMatchObject({ jobId: "native", managedJobId: "managed" });
  expect(result.sources[0].sessions[1]).not.toHaveProperty("managedJobId");
  expect(result.sources[1].sessions[0]).not.toHaveProperty("managedJobId");
  expect(result.totals).toBeNull();
  f.control.mockResolvedValueOnce(reply({ jobs: [native, native] }));
  expect(JSON.stringify((await f.data("claude")).sources)).not.toContain("managedJobId");
  f.parent.toolScope = { deny: ["native:coding_session_control"] };
  expect(await f.data("claude")).not.toHaveProperty("managedJobs");
  expect(active).toHaveBeenCalledTimes(2);
});

test.each(["trae-cn", "qoder-cn", "workbuddy-code"])("%s saved history is never probed as live or presented as idle", async application => {
  const f = fixture(application);
  const result = await f.data();
  expect(f.control).not.toHaveBeenCalled();
  expect(result.sources[0].gaps).toContain("runtime:unsupported");
  expect(result.verdict).toBe("incomplete");
  expect(result.totals).toBeNull();
});

test("cancellation aborts pending work and prevents further dispatch", async () => {
  const f = fixture("codex", "claude", "grok");
  f.control.mockImplementation(async () => new Promise(() => {}));
  const pending = f.read();
  f.abort.abort();
  await expect(pending).rejects.toThrow();
  expect(f.control).toHaveBeenCalledTimes(2);
});

test("does not combine or expose observations from different Codex profiles", async () => {
  const f = fixture("codex");
  const row = { id: "session", title: "private title", cwd: "C:/project", status: "active" };
  f.control.mockResolvedValue(reply({ profileKey: "private-a", sessions: [row] }));
  f.conversations.mockResolvedValue(reply({ profileKey: "private-b", threads: [row], nextCursor: "private-cursor" }));
  const data = await f.data();
  expect(data.sources[0]).toMatchObject({ gaps: ["profile-changed"], sessions: [], cursors: {}, complete: false });
  expect(JSON.stringify(data)).not.toContain("private");
  expect(data.verdict).toBe("incomplete");
});

test("does not report an idle verdict from conflicting live observations", async () => {
  const f = fixture("codex");
  const row = { id: "one", cwd: "C:/project", status: "idle" };
  f.control.mockResolvedValue(reply({ sessions: [row] }));
  f.conversations.mockResolvedValue(reply({ threads: [{ ...row, latestTurn: null }], sharedRuntime: {
    scope: "matching-loaded-threads-only", sessions: [{ id: "one", status: "active" }],
  } }));
  const data = await f.data();
  expect(data.sources[0].gaps).toContain("conflicting-observations");
  expect(data.sources[0].sessions).toMatchObject([{ threadId: "one", state: "unknown" }]);
  expect(data.verdict).toBe("incomplete");
});

test("prioritizes verified work over history and folds same-project children outside the main session limit", async () => {
  const f = fixture("codex-desktop");
  const hint = { event: "submitted", observedAt: new Date().toISOString() };
  const threads = [
    { id: "parent", cwd: "p", latestTurn: null, activityHints: [{ ...hint, secret: "hidden" }, { event: "hidden" }] },
    { id: "child", cwd: "p", latestTurn: null, subagent: true, parentThreadId: "parent" },
    { id: "other", cwd: "elsewhere", latestTurn: null, subagent: true, parentThreadId: "parent" },
    ...Array.from({ length: 18 }, (_, i) => ({ id: "saved" + i, cwd: "p", latestTurn: null })),
    { id: "live", cwd: "p", latestTurn: null },
  ];
  f.conversations.mockResolvedValue(reply({ threads, runtimeGaps: ["runtime:budget", "hidden"],
    sharedRuntime: { scope: "matching-loaded-threads-only", sessions: [{ id: "live", status: "active" }] } }));
  const data = await f.data();
  const source = data.sources[0];
  expect(source.gaps).toContain("runtime:budget");
  expect(source.sessions[0]).toMatchObject({ threadId: "live", state: "running" });
  expect(source.sessions).toHaveLength(20);
  expect(source.sessions[1]).toMatchObject({ threadId: "parent", state: "unknown",
    activityHints: [hint], children: [{ threadId: "child" }] });
  expect(source.unattachedChildren).toMatchObject([{ threadId: "other" }]);
  expect(source.counts).toMatchObject({ running: 1, unknown: 19 });
  expect(source.childCounts.unknown).toBe(2);
  expect(JSON.stringify(data)).not.toContain("hidden");
});

test("reports partial scope when only a child is active and ignores stale hooks", async () => {
  const f = fixture("codex-desktop");
  f.conversations.mockResolvedValue(reply({ threads: [
    { id: "a", cwd: "p", latestTurn: null, activityHints: [{ event: "submitted", observedAt: new Date(0).toISOString() }] },
    { id: "sub", cwd: "p", subagent: true, parentThreadId: "a", latestTurn: null },
  ], sharedRuntime: { scope: "matching-loaded-threads-only", sessions: [{ id: "sub", status: "active" }] } }));
  const data = await f.data();
  expect(data.sources[0].sessions[0].activityHints).toBeUndefined();
  expect(data.sources[0].childCounts.running).toBe(1);
  expect(data.sources[0].counts.running).toBe(0);
  expect(data.totals).toBeNull();
  expect(data.verdict).toBe("incomplete");
});
