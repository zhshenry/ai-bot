import { EventEmitter } from "node:events";
import { describe, expect, it, vi } from "vitest";
import { createLocalAiSessionRoutes } from "./local-ai-sessions.ts";
import type { RouteContext } from "./table.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";

type SessionDeps = Parameters<typeof createLocalAiSessionRoutes>[0];

function fixture(application = "codex", overrides: Partial<NativeCliApps> = {}, codexDesktopJobs?: SessionDeps["codexDesktopJobs"]) {
  const conversations = vi.fn<NonNullable<NativeCliApps["conversations"]>>(async query => ({
    ok: true, text: JSON.stringify({ sharedRuntime: { scope: "matching-loaded-threads-only", sessions: [{ id: "a", status: "active" }] }, threads: [
      { id: "a", cwd: "/tmp/project", title: "task", status: "active", secret: "internal" },
      ...(query.action === "list" ? [{ id: "b", ephemeral: true }] : []),
    ] }),
  }));
  const desk = vi.fn<NonNullable<NativeCliApps["codexDesk"]>>(async (app, query, parent, signal) => {
    const response = await (overrides.conversations ?? conversations)({ application: app, action: "list", cursor: query.cursor, limit: 5 }, parent, signal);
    return { ...JSON.parse(response.text), partial: query.view === "index" };
  });
  const scope = vi.fn<SessionDeps["scope"]>(bot => bot === "viewer" ? { deny: ["native:run_cli"] } : undefined);
  const bots = vi.fn<SessionDeps["bots"]>(() => ["owner", "viewer"].map(id => ({ id, name: id, approvalMode: "ask" })));
  const handler = createLocalAiSessionRoutes({
    codexDesktopJobs, scope, bots,
    apps: { list: () => [{ id: application, name: application }], conversations, run: vi.fn(), codexDesk: desk, ...overrides },
  });
  const send = async (body?: unknown, headers = {}, search = application.startsWith("codex") ? "&botId=owner" : "", response = new EventEmitter()) => {
    const json = vi.fn();
    await handler({
      path: "/api/local-ai/sessions", method: body ? "POST" : "GET",
      url: new URL("http://localhost/api/local-ai/sessions?application=" + application + search),
      req: { headers: { host: "localhost", ...headers }, socket: { remoteAddress: "127.0.0.1" } },
      auth: { kind: "loopback", trust: "owner" }, res: Object.assign(response, { setHeader: vi.fn() }), json, readBody: async () => body,
    } as unknown as RouteContext);
    return json.mock.calls[0].slice(1);
  };
  return { send, conversations, desk, scope, bots };
}

describe("local session desk", () => {
  it("lets the owner recover an old profile even if the new history cannot load", async () => {
    const token = "a".repeat(64);
    const historyProfile = vi.fn(() => ({ legacy: false, token }));
    const { send, conversations } = fixture("hermes", { historyProfile });
    conversations.mockRejectedValueOnce(new Error("empty current profile"));
    expect(await send()).toMatchObject([200, { profile: { legacy: false, token }, unavailable: true, threads: [] }]);
    const body = { application: "hermes", botId: "owner", action: "profile", legacy: true, token, confirmed: true };
    expect((await send({ ...body, confirmed: false }))[0]).toBe(400);
    expect((await send({ ...body, directory: "other" }))[0]).toBe(400);
    expect((await send({ ...body, botId: "viewer" }))[0]).toBe(409);
    expect((await send(body, { "x-ai-bot-companion": "1" }))[0]).toBe(403);
    expect(historyProfile).toHaveBeenCalledTimes(1);
    expect(await send(body)).toMatchObject([200, { ok: true }]);
    expect(historyProfile).toHaveBeenLastCalledWith("hermes", "owner", { legacy: true, token });
  });
  it("shows the authorized conversation and strips ephemeral sessions and private fields", async () => {
    const { send } = fixture();
    const [status, body] = await send();
    expect(status).toBe(200);
    expect(body.threads).toMatchObject([{ id: "a", state: "unknown", boundBotId: "owner", canContinue: false }]);
    expect(body.threads[0]).not.toHaveProperty("secret");
  });

  it.each(["codex", "codex-desktop"])("does not guess a Bot or mix history into %s live checks", async application => {
    const { send, desk, conversations } = fixture(application);
    expect(await send(undefined, {}, "&view=live")).toMatchObject([200, { threads: [], partial: true }]);
    expect(desk).not.toHaveBeenCalled();
    desk.mockResolvedValueOnce({ partial: true, unresolved: 1, threads: [
      { id: "a", status: "active" }, { id: "b", status: "idle" }, { id: "c", status: "notLoaded" },
      { id: "d", status: "active", activeFlags: ["waitingOnApproval"] },
      { id: "e", status: "active", activeFlags: ["waitingOnUserInput"] },
    ].map(row => ({ ...row, title: row.id, modelProvider: "demo", cwd: "p", ephemeral: false })) });
    const [, body] = await send(undefined, {}, "&view=live&botId=viewer");
    expect(body).toMatchObject({ canRead: true, canRun: false, unresolved: 1, partial: true });
    expect(body.threads.map((item: {state: string}) => item.state)).toEqual(["running", "idle", "unknown", "approval", "input"]);
    expect(conversations).not.toHaveBeenCalled();
    expect(desk).toHaveBeenCalledTimes(1);
  });

  it("matches a desktop job only by session and project, without exposing job controls or private fields", async () => {
    const job = { application: "codex-desktop", sessionId: "a", project: "/tmp/project", jobId: "private",
      actions: ["job_stop"], status: "running" as const, queued: false, reason: undefined };
    const jobs = vi.fn(() => [job, { ...job, project: "/private/other", status: "stopping" as const }]);
    const scope = "a".repeat(96);
    const { send, desk } = fixture("codex-desktop", { codexEvidence: () => ({ scope, fingerprint: "test", sourceKey: "account-key" }) }, jobs);
    const request = "&view=live&botId=owner&chatId=visible";
    await send(undefined, {}, "&view=live&botId=viewer&chatId=visible");
    await send(undefined, {}, "&view=live&botId=owner");
    await send(undefined, {}, "&view=index&botId=owner");
    expect((await send(undefined, {}, "&view=index&botId=owner&chatId=visible"))[0]).toBe(400);
    expect((await fixture("codex", {}, jobs).send(undefined, {}, request))[0]).toBe(400);
    expect(jobs).not.toHaveBeenCalled();
    const [, body] = await send(undefined, {}, request);
    expect(jobs).toHaveBeenCalledExactlyOnceWith("owner", "visible", "account-key");
    expect(JSON.stringify(body)).not.toContain("account-key");
    expect(body.managed).toEqual([{ matchedId: "a", title: "task", stopping: false }, { title: "other", stopping: true }]);
    expect(JSON.stringify(body.managed)).not.toMatch(/private|job_stop/);
    desk.mockRejectedValueOnce(new Error("offline"));
    const [, failed] = await send(undefined, {}, request);
    expect(failed).toMatchObject({ issue: "unavailable", managed: [{ title: "project", stopping: false }, { title: "other", stopping: true }] });
  });

  it.each(["codex", "codex-desktop"])("returns one filtered %s page, with no fallback for missing child bindings", async application => {
    const scope = "a".repeat(96);
    const { send, desk, conversations } = fixture(application, { codexEvidence: () => ({ scope, fingerprint: "test", sourceKey: "key" }) });
    desk.mockResolvedValueOnce({ partial: true, nextCursor: "page 2", threads: [
      { id: "child", cwd: "p", subagent: true, title: "hidden", ephemeral: false, status: "active", modelProvider: "x" },
    ] });
    const [, data] = await send(undefined, {}, "&botId=owner&view=index");
    expect(data).toMatchObject({ saved: ["a"], threads: [], partial: true, nextCursor: "page 2" });
    expect(desk).toHaveBeenCalledTimes(1);
    expect(conversations.mock.calls.map(([q]) => q.action)).toEqual(["bindings"]);
    expect((await send(undefined, {}, "&botId=owner&view=index&cursor=x"))[0]).toBe(400);
    expect((await send(undefined, {}, "&botId=owner&view=native&scope=" + "b".repeat(96)))[0]).toBe(409);
    desk.mockResolvedValueOnce({ partial: false, threads: [] });
    await send(undefined, {}, "&botId=owner&view=index&cursor=page%202&scope=" + scope);
    expect(desk.mock.calls[1][1]).toMatchObject({ cursor: "page 2" });
  });

  it("takes the latest real receipts at response time and drops a response after reauthorization", async () => {
    const receipt = { fingerprint: "fixture", sourceKey: "key", scope: "a".repeat(96), content: "ready" as "ready" | "failed" };
    const { send, desk } = fixture("codex", { codexEvidence: () => receipt });
    desk.mockImplementationOnce(async () => { receipt.content = "failed"; return { threads: [], partial: true }; });
    expect(await send(undefined, {}, "&view=live&botId=owner")).toMatchObject([200, { content: "failed" }]);
    desk.mockImplementationOnce(async () => { receipt.scope = "b".repeat(96); return { threads: [], partial: true }; });
    expect(await send(undefined, {}, "&view=live&botId=owner")).toMatchObject([409, { code: "changed" }]);
  });

  it("does not treat a read timeout as missing permission", async () => {
    const { send, desk } = fixture();
    desk.mockRejectedValueOnce(new DOMException("Timeout", "TimeoutError"));
    expect(await send()).toMatchObject([504, { code: "timeout", saved: ["a"] }]);
  });

  it("requires exact bot and local owner confirmation before changing bindings", async () => {
    const { send, conversations } = fixture();
    const bind = { botId: "owner", application: "codex", threadId: "a", action: "bind", confirmed: true };
    expect((await send(undefined, { "x-ai-bot-companion": "1" }))[0]).toBe(403);
    expect((await send(undefined, {}, "&botId=removed"))[0]).toBe(409);
    expect((await send({ ...bind, confirmed: false }))[0]).toBe(400);
    expect((await send({ ...bind, botId: "viewer" }))[0]).toBe(409);
    expect(conversations).not.toHaveBeenCalled();
    expect((await send(bind))[0]).toBe(200);
    expect(conversations).toHaveBeenCalledTimes(1);
  });
});

describe("on-demand native history pages", () => {
  it.each(["claude", "officeace-desktop"])("reads only one %s page per request and stops at a repeated cursor", async application => {
    const { send, conversations, desk } = fixture(application);
    const cursor = "opaque +/=:2";
    const batch = { ok: true, text: JSON.stringify({ threads: [{ id: "a", cwd: "/tmp/project" }, { id: "b", ephemeral: true }], nextCursor: cursor }) };
    conversations.mockResolvedValueOnce(batch);
    const [status, first] = await send(undefined, {}, "&view=page");
    expect(status).toBe(200);
    expect(first).toMatchObject({ selectedBotId: "owner", nextCursor: cursor, threads: [{ id: "a", boundBotId: "owner" }] });
    expect(first).not.toHaveProperty("scope");
    expect(conversations.mock.calls.map(([query]) => query.action)).toEqual(["list", "bindings"]);
    conversations.mockResolvedValueOnce(batch);
    const [nextStatus, second] = await send(undefined, {}, "&view=page&botId=owner&cursor=" + encodeURIComponent(cursor));
    expect(nextStatus).toBe(200);
    expect(second.nextCursor).toBeUndefined();
    expect(conversations.mock.calls.map(([query]) => query).filter(query => query.action === "list")).toEqual([
      { application, action: "list", limit: 5 }, { application, action: "list", limit: 5, cursor },
    ]);
    expect(desk).not.toHaveBeenCalled();
  });
  it("keeps all rows when a source ignores the page size and offers no cursor", async () => {
    const { send, conversations } = fixture("pi");
    const threads = Array.from({ length: 7 }, (_, index) => ({ id: String(index) }));
    conversations.mockResolvedValueOnce({ ok: true, text: JSON.stringify({ threads, nextCursor: null }) });
    const [status, result] = await send(undefined, {}, "&view=page&botId=viewer");
    expect(status).toBe(200);
    expect(result).toMatchObject({ selectedBotId: "viewer", capabilities: { canBind: false }, threads });
    expect(result.nextCursor).toBeUndefined();
    expect(conversations.mock.calls[0][1].botId).toBe("viewer");
  });
  it("requires an authorized Bot on continuation and rejects mixed views or invalid cursors before reading", async () => {
    const { send, conversations, scope } = fixture("claude");
    for (const query of ["&view=page&cursor=x", "&view=page&botId=owner&cursor=", "&view=page&botId=owner&cursor=" + "x".repeat(4097),
      "&view=page&botId=owner&cursor=%0a", "&view=page&scope=" + "a".repeat(96), "&view=page&chatId=x", "&view=native", "&botId=owner&cursor=x"]) {
      expect((await send(undefined, {}, query))[0]).toBe(400);
    }
    expect((await send(undefined, {}, "&view=page&botId=removed&cursor=x"))[0]).toBe(409);
    scope.mockReturnValue({ allow: ["native:codex_threads"] });
    expect((await send(undefined, {}, "&view=page&botId=owner&cursor=x"))[0]).toBe(409);
    expect(conversations).not.toHaveBeenCalled();
    for (const app of ["codex", "codex-desktop"]) {
      const other = fixture(app);
      expect((await other.send(undefined, {}, "&view=page&botId=owner"))[0]).toBe(400);
      expect(other.desk).not.toHaveBeenCalled();
      expect(other.conversations).not.toHaveBeenCalled();
    }
  });
  it.each(["Bot", "permissions", "source", "connection"])("discards in-flight rows on a change to the %s", async change => {
    let current = true;
    const { send, conversations, scope, bots } = fixture("claude", { captureSource: () => () => current });
    const response = new EventEmitter();
    conversations.mockImplementationOnce(async () => {
      if (change === "Bot") bots.mockReturnValue([]);
      if (change === "permissions") scope.mockReturnValue({ deny: ["native:coding_threads"] });
      if (change === "source") current = false;
      if (change === "connection") response.emit("close");
      return { ok: true, text: JSON.stringify({ threads: [{ id: "stale" }], nextCursor: "more" }) };
    });
    const [status, result] = await send(undefined, {}, "&view=page", response);
    expect(status).toBe(409);
    expect(result).not.toHaveProperty("threads");
    expect(conversations).toHaveBeenCalledTimes(1);
    expect(conversations.mock.calls[0][2].aborted).toBe(change === "connection");
  });
});

describe("desktop session contracts", () => {
  const post = (application: string, action: string, threadId = "a") => ({ botId: "owner", application, threadId, action, confirmed: true });
  it("accepts nullable CodeAI metadata and limits native opening to the bound project", async () => {
    const { send } = fixture("codeai-desktop", { openChat: async () => true,
      conversations: async ({ action }) => ({ ok: true, text: JSON.stringify({ threads: action === "bindings" ? [{ id: "b", cwd: "p" }] : [
        { id: "a", cwd: "p", model: null, updatedAt: null, status: "unknown" }, { id: "b", cwd: "p", status: "unknown" }] }) }) });
    const [status, result] = await send();
    expect(status).toBe(200);
    expect(result.threads).toMatchObject([{ canOpenNative: false, state: "unknown" }, { canOpenNative: true, boundBotId: "owner" }]);
    expect((await send(post("codeai-desktop", "open")))[0]).toBe(409);
  });
  it("preserves opaque cursors, cloud origin and waiting phases without granting cloud bindings or edits", async () => {
    const application = "officeace-desktop";
    const { send } = fixture(application, { conversations: async ({ action, cursor }) => ({ ok: true, text: JSON.stringify(action === "bindings" ? { threads: [] }
      : cursor === "opaque:2" ? { threads: [{ id: "b", status: "pending" }] }
        : { threads: [{ id: "cloud-a", cloud: true, cloudState: "wait_user" }], nextCursor: "opaque:2" }) }) });
    const [status, result] = await send();
    expect(status).toBe(200);
    expect(result.threads).toMatchObject([{ origin: "cloud", state: "waiting-user", canBind: false, canRename: false }, { state: "running" }]);
    expect((await send(post(application, "bind", "cloud-a")))[0]).toBe(409);
  });
  it.each(["officeace-desktop", "workbuddy-desktop", "qoder-cn-desktop", "trae-cn-desktop"])(
    "requires a matching current turn before stopping or editing %s", async application => {
      let runtimeKey = "a".repeat(64);
      const sessionKey = "c".repeat(64), actions: string[] = [];
      const { send } = fixture(application, { control: async query => {
        if (query.action === "active_list") return { ok: true, text: JSON.stringify({ threads: [] }) };
        if (query.action === "status") return { ok: true, text: JSON.stringify({ id: "a", project: "/tmp/project", status: "running", sessionKey, runtimeKey,
          turnId: "t", agentId: "ag", canStop: true }) };
        actions.push(query.action);
        expect(query).toMatchObject({ sessionKey });
        if (query.action === "interrupt") expect(query).toMatchObject({ runtimeKey });
        return { ok: true, text: JSON.stringify({ status: query.action === "interrupt" ? "stop-requested" : "renamed" }) };
      } });
      const [, data] = await send();
      const row = data.threads[0];
      expect(row.canStop).toBe(true);
      expect(row.stopToken).toMatch(/^[a-f0-9]{64}$/);
      expect(row).not.toHaveProperty("runtimeKey");
      const stop = { ...post(application, "stop"), stopToken: row.stopToken };
      runtimeKey = "d".repeat(64);
      expect((await send(stop))[0]).toBe(409);
      expect(actions).toEqual([]);
      runtimeKey = "a".repeat(64);
      expect(await send(stop)).toEqual([200, { ok: true, status: "stop-requested" }]);
      expect((await send({ ...post(application, "rename"), title: "Title" }))[0]).toBe(200);
      expect(actions).toEqual(["interrupt", "rename"]);
    });
  it.each(["claude", "claude-desktop"])("delegates supported %s history actions and reports their actual result", async application => {
    const historyAction = vi.fn<NonNullable<NativeCliApps["historyAction"]>>(async (_, id, action) => ({ status: action === "fork" ? "forked" : "renamed", threadId: id }));
    const { send } = fixture(application, { historyAction });
    expect(await send(post(application, "fork"))).toEqual([200, { ok: true, status: "forked", threadId: "a" }]);
    expect(await send({ ...post(application, "rename"), title: "Renamed" })).toEqual([200, { ok: true, status: "renamed", threadId: "a" }]);
    expect((await send(post(application, "compact")))[0]).toBe(409);
    expect(historyAction).toHaveBeenCalledTimes(2);
  });
  it.each(["pi", "grok", "hermes", "workbuddy-code", "trae-cn", "codex", "codex-desktop", "claude", "claude-desktop"])(
    "exposes only the native history actions of idle %s sessions", async application => {
      const id = application === "pi" ? "C:/Users/dev/AppData/Local/" + "project/".repeat(70) + "a.jsonl" : "a";
      const forkOnly = application === "trae-cn";
      const claude = application.startsWith("claude");
      const status = application.startsWith("codex") ? "started" : application === "hermes" ? "skipped" : "compacted";
      const historyAction = vi.fn<NonNullable<NativeCliApps["historyAction"]>>(async (_, threadId, action) => ({
        status: action === "compact" ? status : "forked", threadId,
      }));
      const { send } = fixture(application, { historyAction, conversations: async ({ action }) => ({
        ok: true, text: JSON.stringify({ threads: action === "list" ? [
          { id, status: "notLoaded", model: "selected", cwd: "project" }, { id: "unknown", status: "unknown" },
        ] : [] }),
      }) });
      const [, data] = await send();
      expect(data.threads).toMatchObject([
        { state: application.startsWith("codex") ? "unknown" : "idle", canBind: true, canFork: true, canCompact: !claude && !forkOnly, canRename: application === "pi" || claude },
        { state: "unknown", canBind: false, canFork: false, canCompact: false, canRename: false },
      ]);
      expect((await send(post(application, "fork", id)))[0]).toBe(200);
      expect(await send(post(application, "compact", id))).toMatchObject(claude || forkOnly ? [409, {}] : [200, { ok: true, status }]);
    });
  it("rejects a changed source before dispatching history changes or bindings", async () => {
    const historyAction = vi.fn<NonNullable<NativeCliApps["historyAction"]>>(async (_, threadId) => ({ status: "forked", threadId }));
    const { send, conversations } = fixture("codex", { historyAction, captureSource: () => () => false });
    expect((await send(post("codex", "fork")))[0]).toBe(409);
    expect((await send(post("codex", "bind")))[0]).toBe(409);
    expect(historyAction).not.toHaveBeenCalled();
    expect(conversations).not.toHaveBeenCalled();
  });
});
