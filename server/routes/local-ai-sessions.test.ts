import { describe, expect, it, vi } from "vitest";
import { createLocalAiSessionRoutes } from "./local-ai-sessions.ts";
import type { RouteContext } from "./table.ts";
import type { NativeCliApps } from "../native-cli-apps.ts";

function fixture(application = "codex", overrides: Partial<NativeCliApps> = {}) {
  const conversations = vi.fn<NonNullable<NativeCliApps["conversations"]>>(async query => ({
    ok: true, text: JSON.stringify({ threads: [
      { id: "a", cwd: "/tmp/project", title: "task", status: "active", secret: "internal" },
      ...(query.action === "list" ? [{ id: "b", ephemeral: true }] : []),
    ] }),
  }));
  const handler = createLocalAiSessionRoutes({
    apps: { list: () => [{ id: application, name: application }], conversations, run: vi.fn(), ...overrides },
    scope: bot => bot === "viewer" ? { deny: ["native:run_cli"] } : undefined,
    bots: () => ["owner", "viewer"].map(id => ({ id, name: id, approvalMode: "ask" })),
  });
  const send = async (body?: unknown, headers = {}, search = "") => {
    const json = vi.fn();
    await handler({
      path: "/api/local-ai/sessions", method: body ? "POST" : "GET",
      url: new URL("http://localhost/api/local-ai/sessions?application=" + application + search),
      req: { headers: { host: "localhost", ...headers }, socket: { remoteAddress: "127.0.0.1" } },
      auth: { kind: "loopback", trust: "owner" }, res: { setHeader: vi.fn() }, json, readBody: async () => body,
    } as unknown as RouteContext);
    return json.mock.calls[0].slice(1);
  };
  return { send, conversations };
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
    expect(body.threads).toMatchObject([{ id: "a", state: "running", boundBotId: "owner" }]);
    expect(body.threads[0]).not.toHaveProperty("secret");
  });
  it("keeps only previously visible Codex Desktop child bindings verified against the same project", async () => {
    const primary = { id: "main", cwd: "p" }, child = { id: "child", cwd: "p" };
    const { send } = fixture("codex-desktop", { conversations: async query => {
      const threads = query.action === "bindings" ? [child, { id: "changed", cwd: "q" }, { id: "gone", cwd: "p" }]
        : query.includeSubagents ? [primary, child, child, { id: "changed", cwd: "p" }, { id: "unbound", cwd: "p" }] : [primary];
      return { ok: true, text: JSON.stringify({ threads }) };
    } });
    expect((await send())[1].threads).toMatchObject([{ id: "main" }, { id: "child", boundBotId: "owner" }]);
  });

  it("preserves the Codex Desktop main list when the optional old binding lookup fails", async () => {
    const { send } = fixture("codex-desktop", { conversations: async query => {
      if (query.includeSubagents) throw new Error("unavailable");
      return { ok: true, text: JSON.stringify({ threads: [{ id: query.action === "bindings" ? "extra" : "main", cwd: "p" }] }) };
    } });
    expect((await send())[1].threads).toMatchObject([{ id: "main" }]);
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
        { state: "idle", canBind: true, canFork: true, canCompact: !claude && !forkOnly, canRename: application === "pi" || claude },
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
