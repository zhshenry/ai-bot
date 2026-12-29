import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import { WebSocketServer } from "ws";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { InstanceConfigMap, SendTurnInput } from "./contracts.ts";
import { codexConversation, codexNativeModels, readCodexConversations, readCodexDesk } from "./codex-conversations.ts";
import { CodexDriver } from "./drivers/codex.ts";
import { switchConnector } from "./connector-packages/runtime.ts";
import { createNativeCliApps } from "./native-cli-apps.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const cli = fileURLToPath(new URL("./testing/fake-codex-conversations.ts", import.meta.url));
let scratch: string, environment: Record<string, string>, configs: InstanceConfigMap, parent: SendTurnInput;
const signal = () => new AbortController().signal;
const apps = () => createNativeCliApps(() => configs, kind => kind === "codex" ? CodexDriver : undefined);
const state = () => JSON.parse(readFileSync(environment.FAKE_CODEX_CONVERSATIONS, "utf8"));
const save = (value: object) => writeFileSync(environment.FAKE_CODEX_CONVERSATIONS, JSON.stringify(value));
const calls = (): any[] => {
  try { return readFileSync(environment.FAKE_CODEX_CALL_LOG, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)); } catch { return []; }
};
const query = (action: "list" | "read" | "bind" | "unbind" | "bindings", threadId?: string, turn = parent) => apps().conversations!({ application: "codex", action, threadId }, turn, signal());

it("checks the real source before fork and compaction and retries only empty rollouts", async () => {
  const desk = apps();
  expect(await desk.historyAction!("codex", "alpha", "fork", parent, signal())).toEqual({ status: "forked", threadId: "alpha-fork" });
  expect(await desk.historyAction!("codex", "beta", "compact", parent, signal())).toEqual({ status: "compacted", threadId: "beta" });
  save({ ...state(), emptyRollout: 2 });
  const renamed = await desk.control!({ application: "codex", action: "rename", threadId: "alpha", title: "renamed" }, parent, signal(), async () => true);
  expect(renamed.ok, renamed.text).toBe(true);
  expect(calls().filter(call => call.method === "thread/name/set")).toHaveLength(3);
  save({ ...state(), reportedHome: scratch });
  await expect(desk.historyAction!("codex", "alpha", "fork", parent, signal())).rejects.toThrow("profile");
  expect(calls().filter(call => call.method === "thread/fork")).toHaveLength(1);
});

it.each(["failed", "missing"])("refuses to report successful compaction after a %s receipt", async compact => {
  save({ ...state(), compact });
  await expect(apps().historyAction!("codex", "alpha", "compact", parent, signal())).rejects.toThrow(/compaction/i);
  expect(calls().filter(call => call.method === "thread/compact/start")).toHaveLength(1);
});

it("releases the Codex session lock after an incomplete compaction is cancelled", async () => {
  save({ ...state(), compact: "hang" });
  const controller = new AbortController();
  const action = apps().historyAction!("codex", "alpha", "compact", parent, controller.signal);
  const result = expect(action).rejects.toThrow(/cancel/i);
  await expect.poll(() => calls().some(call => call.method === "thread/compact/start"), { timeout: 8000 }).toBe(true);
  controller.abort();
  await result;
  save({ ...state(), compact: "ok" });
  expect(await apps().historyAction!("codex", "alpha", "compact", parent, signal())).toEqual({ status: "compacted", threadId: "alpha" });
});

it("does not manufacture notLoaded when native runtime status is missing", () => {
  expect(codexConversation({ id: "missing-status", cwd: "C:/fixture", modelProvider: "fixture" }).status).toBe("unknown");
});

beforeEach(() => {
  scratch = mkdtempSync(join(tmpdir(), "aibot-codex-conversations-"));
  const home = join(scratch, ".codex"); mkdirSync(home);
  writeFileSync(join(home, "config.toml"), 'model = "native-model"\nmodel_provider = "fixture"\n');
  chmodSync(cli, 0o755);
  environment = { HOME: scratch, USERPROFILE: scratch, CODEX_HOME: home, CODEX_SQLITE_HOME: home,
    FAKE_CODEX_CONVERSATIONS: join(scratch, "history.json"), FAKE_CODEX_CALL_LOG: join(scratch, "calls.jsonl") };
  configs = { codex: { driver: "codex", cliConnected: true, config: { cli }, environment } };
  parent = { botId: crypto.randomUUID(), threadId: crypto.randomUUID(), text: "Manage Codex", approvalMode: "full", system: "Do not inject the manager persona", model: "pi-model" };
  save({ instructions: "original persona", threads: ["alpha", "beta"].map(id => ({ id, cwd: scratch, modelProvider: "fixture", model: "native-model", name: `${id} project`, status: { type: "notLoaded" }, ephemeral: false })),
    turns: { alpha: [{ id: "seed-1", status: "completed", items: [{ type: "userMessage", content: [{ type: "text", text: "remember blue orchid" }] }] },
      { id: "seed-2", status: "completed", items: [{ type: "agentMessage", text: "seed answer" }] }], beta: [] } });
});
afterEach(() => removeTempDir(scratch));

async function sharedFixture() {
  const home = environment.CODEX_HOME;
  mkdirSync(join(home, "app-server-control"));
  writeFileSync(join(home, "app-server-control", "app-server-control.sock"), "fixture");
  const data = state();
  data.account = { type: "chatgpt", email: "fixture@example.invalid" };
  Object.assign(data.threads[0], { path: join(home, "sessions", "alpha.jsonl"), createdAt: 1234 });
  save(data);
  const http = createServer();
  await new Promise<void>(resolve => http.listen(0, "127.0.0.1", resolve));
  const address = http.address();
  if (!address || typeof address === "string") throw new Error("Expected a shared fixture port.");
  environment.FAKE_CODEX_PROXY_PORT = String(address.port);
  const socket = new WebSocketServer({ server: http });
  const peer = {
    home, account: data.account, thread: { ...data.threads[0], status: { type: "active" } }, drop: false, persist: true, methods: [] as string[],
    loaded: ["alpha", "other"], live: new Map<string, any>(), repeatCursor: false, changeAccount: false,
    close() { for (const client of socket.clients) client.terminate(); socket.close(); http.close(); },
  };
  socket.on("connection", client => client.on("message", bytes => {
    const { id, method, params } = JSON.parse(bytes.toString());
    if (id === undefined) return;
    peer.methods.push(method);
    const reply = (result: unknown) => client.send(JSON.stringify({ id, result }));
    switch (method) {
      case "initialize": reply({ codexHome: peer.home }); break;
      case "account/read": reply({ account: peer.account }); break;
      case "thread/turns/list": reply({ data: [{ id: "active-turn", status: "inProgress" }] }); break;
      case "thread/loaded/list": {
        if (peer.changeAccount) peer.account = { type: "chatgpt", email: "changed@example.invalid" };
        const start = Number(params.cursor) || 0, end = start + (params.limit || 100);
        reply({ data: peer.loaded.slice(start, end), nextCursor: peer.repeatCursor ? "0" : end < peer.loaded.length ? String(end) : null });
        break;
      }
      case "thread/read": reply({ thread: peer.live.get(params.threadId) ?? peer.thread }); break;
      case "thread/name/set": {
        peer.thread.name = params.name;
        if (peer.persist) {
          const next = state();
          next.threads[0].name = params.name;
          save(next);
        }
        if (peer.drop) client.terminate(); else reply({});
        break;
      }
      default: client.terminate();
    }
  }));
  return peer;
}

describe("Codex connection detail", () => {
  it("keeps adapter previews out of live and bound titles, and rejects a mid-query account switch", async () => {
    const peer = await sharedFixture();
    try {
      const data = state(), row = data.threads[0];
      Object.assign(row, { name: null, preview: "private fallback" });
      save(data);
      peer.loaded = ["alpha"];
      Object.assign(peer.thread, row, { status: { type: "active" } });
      const adapter = readFileSync("connector-sources/apps/codex/connectors/desktop/adapter.js", "utf8").trim().replace(/^export default /, "");
      switchConnector("codex-desktop", { instance: "fixture", config: { service: "codex-desktop", source: "desktop" }, tools: ["session"], adapter });
      const live = () => readCodexDesk(cli, environment, "codex-desktop", { view: "live" }, signal());
      const bound = (extra = {}) => readCodexDesk(cli, environment, "codex-desktop", { view: "bound", threadId: "alpha" }, signal(), { ...codexConversation(row), ...extra });
      expect((await live()).threads[0].title).toBe("alpha");
      expect((await bound()).threads[0].title).toBe("alpha");
      await expect(bound({ parentThreadId: "beta" })).rejects.toThrow("Binding changed");
      await expect(bound({ modelProvider: "changed" })).rejects.toThrow("Binding changed");
      peer.changeAccount = true;
      expect(await live()).toMatchObject({ threads: [], partial: true });
    } finally { peer.close(); switchConnector("codex-desktop", undefined); }
  });

  it.each(["codex", "codex-desktop"])("reads one preview page of main %s sessions without fetching turns or filling gaps", async application => {
    const row = state().threads[0];
    save({ ...state(), threads: [
      { ...row, name: null, preview: "private message" },
      { ...row, id: "child", source: { subAgent: { threadSpawn: { parentThreadId: "alpha" } } } },
      { ...row, id: "guard", source: { subagent: { other: "guardian" } } },
      { ...row, id: "tmp", ephemeral: true }, { ...row, id: "dup", source: "subAgent" },
      { ...row, id: "later" },
    ] });
    const first = await readCodexDesk(cli, environment, application, { view: "index" }, signal());
    expect(first.threads.map(t => t.title)).toEqual(["alpha"]);
    expect(first.nextCursor).toBe("5");
    expect(JSON.stringify(first)).not.toContain("private");
    expect(calls().filter(call => call.method.startsWith("thread/")).map(call => call.method)).toEqual(["thread/list"]);
    const params = calls().find(call => call.method === "thread/list").params;
    expect(params).toMatchObject({ limit: 5, useStateDbOnly: true, sortKey: "updated_at" });
    expect(params.sourceKinds.some((kind: string) => kind.startsWith("sub"))).toBe(false);
    expect((await readCodexDesk(cli, environment, application, { view: "index", cursor: "5" }, signal())).threads[0].id).toBe("later");
    await readCodexDesk(cli, environment, application, { view: "native" }, signal());
    expect(calls().filter(c => c.method === "thread/list").at(-1).params).not.toHaveProperty("useStateDbOnly");
  });

  it("verifies loaded mains beyond the hundredth ID, excluding child-only work without reading turns", async () => {
    const peer = await sharedFixture();
    try {
      const data = state();
      data.threads = Array.from({ length: 103 }, (_, i) => {
        const id = "row-" + i;
        const source = i < 100 ? { subagent: { thread_spawn: { parent_thread_id: "row-100" } } } : "vscode";
        const row = { ...data.threads[0], id, source, path: join(scratch, id + ".jsonl") };
        peer.live.set(id, { ...row, status: { type: "active", activeFlags: i === 101 ? ["waitingOnApproval"] : i === 102 ? ["waitingOnUserInput"] : [] } });
        return row;
      });
      peer.loaded = [...peer.live.keys(), "row-100"];
      save(data);
      const live = await apps().codexDesk!("codex", { view: "live" }, parent, signal());
      expect(live.threads.map(t => t.id).sort()).toEqual(["row-100", "row-101", "row-102"]);
      expect(live.partial).toBe(true);
      expect(peer.methods.filter(method => method === "thread/loaded/list")).toHaveLength(2);
      expect(peer.methods).not.toContain("thread/turns/list");
      expect(calls().some(c => c.params.includeTurns || c.method === "thread/list" || c.method === "thread/turns/list")).toBe(false);
      peer.loaded = ["row-1"];
      expect((await apps().codexDesk!("codex", { view: "live" }, parent, signal())).threads).toEqual([]);
      peer.account = { type: "chatgpt", email: "different@example.invalid" };
      expect(await apps().codexDesk!("codex", { view: "live" }, parent, signal())).toMatchObject({ threads: [], partial: true });
    } finally { peer.close(); }
  });
});

describe("Codex native conversation management", () => {
  const overview = () => readCodexConversations(cli, environment, {
    application: "codex-desktop", action: "list", overview: true,
  }, signal(), true);

  it("discovers active Desktop sessions beyond the first history page, first ten matches and first hundred loaded IDs", async () => {
    const peer = await sharedFixture();
    try {
      const data = state();
      data.threads = Array.from({ length: 101 }, (_, index) => {
        const id = "row-" + (index + 1);
        const thread = { ...data.threads[0], id, path: join(scratch, id + ".jsonl") };
        data.turns[id] = [];
        peer.live.set(id, { ...thread, status: { type: [11, 21, 101].includes(index + 1) ? "active" : "idle" } });
        return thread;
      });
      peer.loaded = [...peer.live.keys()];
      save(data);
      const result = await overview();
      expect(result.threads.slice(0, 3).map((row: any) => row.id)).toEqual(["row-11", "row-21", "row-101"]);
      expect(result.sharedRuntime.sessions.filter((row: any) => row.activeTurnId).map((row: any) => row.id)).toEqual(["row-11", "row-21", "row-101"]);
      expect(result.nextCursor).toBe("20");
      expect(peer.methods.filter(method => method === "thread/loaded/list")).toHaveLength(2);
      expect(calls().some(call => call.params.includeTurns || call.method === "thread/resume")).toBe(false);
    } finally { peer.close(); }
  });

  it("reports unavailable, mismatched and incomplete shared observations without claiming idle", async () => {
    expect((await overview()).runtimeGaps).toContain("runtime:profile-unverified");
    save({ ...state(), account: { type: "chatgpt", email: "fixture@example.invalid" } });
    expect((await overview()).runtimeGaps).toContain("runtime:no-shared-service");
    const peer = await sharedFixture();
    try {
      peer.loaded = ["alpha"];
      peer.repeatCursor = true;
      const repeated = await overview();
      expect(repeated.runtimeGaps).toContain("runtime:invalid-page");
      expect(repeated.sharedRuntime.sessions[0].id).toBe("alpha");
      peer.repeatCursor = false;
      peer.thread.cwd = peer.home;
      expect((await overview()).runtimeGaps).toContain("runtime:identity-mismatch");
      peer.account.email = "other@example.invalid";
      const mismatch = await overview();
      expect(mismatch.runtimeGaps).toContain("runtime:profile-unverified");
      expect(mismatch.sharedRuntime).toBeUndefined();
    } finally { peer.close(); }
  });

  it("keeps active children attached to their parent and excludes Guardian even if source filters are ignored", async () => {
    const peer = await sharedFixture();
    try {
      const data = state();
      const child = { ...data.threads[0], id: "child", source: { subAgent: { threadSpawn: { parentThreadId: "alpha" } } } };
      const guardian = { ...data.threads[0], id: "review", source: { subagent: { other: "guardian" } } };
      data.threads.push(child, guardian);
      data.turns.child = [];
      peer.loaded = ["alpha", "child", "review"];
      for (const row of [child, guardian]) peer.live.set(row.id, { ...row, status: { type: "active" } });
      save(data);
      const desktop = { application: "codex-desktop", action: "list" } as const;
      const main = await readCodexConversations(cli, environment, desktop, signal());
      expect(main.threads.map((row: any) => row.id)).toEqual(["alpha", "beta"]);
      const all = await readCodexConversations(cli, environment, { ...desktop, includeSubagents: true }, signal());
      expect(all.threads).toMatchObject([{ id: "alpha" }, { id: "beta" }, { id: "child", subagent: true, parentThreadId: "alpha" }]);
      const observed = await overview();
      expect(observed.threads[1]).toMatchObject({ id: "child", subagent: true, parentThreadId: "alpha" });
      expect(observed.sharedRuntime.sessions.map((row: any) => row.id)).toEqual(["alpha", "child"]);
    } finally { peer.close(); }
  });

  it("keeps explicit Desktop child history readable without a shared service", async () => {
    const data = state();
    data.threads[1].source = { subagent: { thread_spawn: { parent_thread_id: "alpha" } } };
    save(data);
    const desktop = { application: "codex-desktop", action: "list" } as const;
    expect((await readCodexConversations(cli, environment, desktop, signal())).threads).toHaveLength(1);
    const all = await readCodexConversations(cli, environment, { ...desktop, includeSubagents: true }, signal());
    expect(all.threads[1]).toMatchObject({ id: "beta", subagent: true, parentThreadId: "alpha" });
    expect(all.sharedRuntime).toBeUndefined();
  });

  it("refuses a different CLI home before collecting loaded sessions", async () => {
    const peer = await sharedFixture();
    try {
      peer.home = scratch;
      await expect(apps().control!({ application: "codex", action: "active_list" }, parent, signal(), async () => false, true)).rejects.toThrow(/profile/);
      expect(peer.methods).not.toContain("thread/loaded/list");
    } finally { peer.close(); }
  });

  it("continues beyond a Guardian-only history page and preserves a real user's matching title", async () => {
    const data = state();
    const rows = Array.from({ length: 20 }, (_, i) => ({ ...data.threads[0], id: "internal-" + i, source: { subagent: { other: "guardian" } } }));
    save({ ...data, threads: [...rows, { ...data.threads[0], name: "Guardian review" }] });
    for (const application of ["codex", "codex-desktop"] as const) {
      const result = await readCodexConversations(cli, environment, { action: "list", application, overview: true }, signal(), true);
      expect(result.threads).toMatchObject([{ id: "alpha", title: "Guardian review" }]);
    }
  });

  it("reports the active CLI session after twenty idle sessions while omitting Guardian", async () => {
    const peer = await sharedFixture();
    try {
      peer.loaded = Array.from({ length: 22 }, (_, i) => "cli-" + (i + 1));
      for (const [index, id] of peer.loaded.entries()) {
        peer.live.set(id, { ...peer.thread, id, status: { type: index < 20 ? "idle" : "active" },
          source: index === 21 ? { subagent: { other: "guardian" } } : "cli" });
      }
      const result = await apps().control!({ application: "codex", action: "active_list", limit: 20 }, parent, signal(), async () => false, true);
      const body = JSON.parse(result.text);
      expect(body.sessions).toHaveLength(21);
      expect(body.sessions.filter((row: any) => row.status === "active")).toMatchObject([{ id: "cli-21", activeTurnId: "active-turn" }]);
      expect(body.sessions.some((row: any) => row.id === "cli-22")).toBe(false);
      expect(peer.methods).not.toContain("thread/resume");
    } finally { peer.close(); }
  });

  it("marks a bounded scan incomplete when the loaded service advertises another page", async () => {
    const peer = await sharedFixture();
    try {
      peer.loaded = Array(501).fill("alpha");
      const result = await overview();
      expect(peer.methods.filter(method => method === "thread/loaded/list")).toHaveLength(5);
      expect(result.runtimeGaps).toContain("runtime:budget");
      expect(result.sharedRuntime.sessions).toMatchObject([{ id: "alpha", status: "active" }]);
    } finally { peer.close(); }
  });

  it("checks only the latest turn metadata and never treats an unfinished interruption as a confirmed stop", async () => {
    const data = state();
    data.turns.alpha.push({ id: "unsettled", status: "interrupted", completedAt: null, items: [{ type: "agentMessage", text: "private body" }] });
    data.turns.beta.push({ id: "ended", status: "failed", completedAt: 1234, error: { message: "private error" } });
    save(data);
    const list = await query("list");
    expect(JSON.parse(list.text).threads).toMatchObject([
      { latestTurn: { id: "unsettled", status: "unknown" } }, { latestTurn: { id: "ended", status: "failed", completedAt: 1234 } },
    ]);
    expect(list.text).not.toContain("private");
    const status = await apps().control!({ application: "codex", action: "status", threadId: "alpha" }, parent, signal(), async () => { throw Error("Unexpected approval"); });
    expect(JSON.parse(status.text)).toMatchObject({ source: "saved-history", canControlCurrentTurn: false, thread: { latestTurn: { status: "unknown" } } });
    expect(status.text).not.toContain("private");
    const checks = calls().filter(c => c.method === "thread/turns/list");
    expect(checks).toHaveLength(3);
    for (const check of checks) expect(check.params).toMatchObject({ limit: 1, itemsView: "notLoaded", sortDirection: "desc" });
    expect(calls().some(c => c.params?.includeTurns || c.method === "thread/resume")).toBe(false);
    expect(JSON.parse((await query("read", "alpha")).text).turns[0].status).toBe("unknown");
  });

  it("separates absent, unavailable and terminal turns without reading legacy messages", async () => {
    const data = state();
    data.turns.alpha[1].completedAt = 23;
    save(data);
    expect(JSON.parse((await query("list")).text).threads).toMatchObject([{ latestTurn: { status: "completed" } }, { latestTurn: null }]);
    data.turns.alpha[1].status = "interrupted";
    save(data);
    expect(JSON.parse((await query("list")).text).threads[0].latestTurn.status).toBe("interrupted");
    save({ ...data, legacy: true });
    expect(JSON.parse((await query("list")).text).threads[0].latestTurn).toEqual({ status: "unavailable" });
    expect(calls().some(c => c.params?.includeTurns)).toBe(false);
  });

  it("links only executions verified in the same live profile, project, conversation and turn", async () => {
    const peer = await sharedFixture();
    try {
      const list = () => apps().conversations!({ application: "codex", action: "list" }, parent, signal(), true);
      const runtime = () => apps().control!({ application: "codex", action: "active_list" }, parent, signal(), async () => false, true);
      const a = JSON.parse((await list()).text).sharedRuntime.sessions[0];
      const b = JSON.parse((await runtime()).text).sessions[0];
      expect(a.executionKey).toMatch(/^[a-f0-9]{64}$/);
      expect(a.executionKey).toBe(b.executionKey);
      peer.thread.cwd = environment.CODEX_HOME;
      expect(JSON.parse((await runtime()).text).sessions[0].executionKey).not.toBe(a.executionKey);
      expect(JSON.parse((await list()).text).sharedRuntime).toBeUndefined();
      expect(peer.methods).not.toContain("turn/start");
    } finally { peer.close(); }
  });

  it("only queues on the inspected account, project and active turn", async () => {
    const peer = await sharedFixture();
    try {
      const instance = apps();
      const input = { application: "codex", threadId: "alpha" } as const;
      const status = await instance.control!({ ...input, action: "status" }, parent, signal(), async () => false, true);
      const { profileKey, project } = JSON.parse(status.text);
      expect(profileKey).toBeTruthy();
      const queue = () => instance.control!({ ...input, action: "queue", turnId: "active-turn", message: "test" },
        parent, signal(), async () => true, false, { profileKey, project });
      const data = state();
      await expect(queue()).rejects.toThrow(/turn changed/);
      data.turns.alpha.push({ id: "active-turn", status: "inProgress" });
      save({ ...data, account: { type: "chatgpt", email: "other@example.invalid" } });
      await expect(queue()).rejects.toThrow(/account or project/);
      save({ ...data, threads: [{ ...data.threads[0], cwd: environment.CODEX_HOME }] });
      await expect(queue()).rejects.toThrow(/account or project/);
      expect(calls().filter(c => c.method === "thread/queue/add")).toHaveLength(0);
      save(data);
      expect(JSON.parse((await queue()).text)).toMatchObject({ status: "queued" });
      expect(calls().filter(c => c.method === "thread/queue/add")).toHaveLength(1);
    } finally { peer.close(); }
  });

  const sharedRename = () => apps().control!({ application: "codex", action: "rename", title: "Changed", threadId: "alpha" }, parent, signal(), async () => true);
  it("reports exact loaded activity separately and confirms shared rename in independent history", async () => {
    const peer = await sharedFixture();
    try {
      for (const result of [await query("list"), await query("read", "alpha")]) {
        expect(JSON.parse(result.text).sharedRuntime.sessions).toEqual([{ id: "alpha", status: "active" }]);
        expect(result.text).not.toContain("fixture@example.invalid");
        expect(result.text).not.toContain("alpha.jsonl");
      }
      const result = await sharedRename();
      expect(JSON.parse(result.text)).toMatchObject({ status: "renamed", source: "shared-server", desktopSync: "unverified" });
      expect(peer.methods.filter(m => m === "thread/name/set")).toHaveLength(1);
      expect(calls().filter(c => c.method === "thread/name/set")).toHaveLength(0);
      expect(state().threads[0].name).toBe("Changed");
    } finally { peer.close(); }
  });
  it.each(["home", "account", "file", "notLoaded"])("never sends a write to an ineligible peer (%s)", async mismatch => {
    const peer = await sharedFixture();
    try {
      if (mismatch === "home") peer.home = scratch;
      if (mismatch === "account") peer.account.email = "another@example.invalid";
      if (mismatch === "file") peer.thread.path = join(scratch, "another.jsonl");
      if (mismatch === "notLoaded") peer.thread.status.type = "notLoaded";
      expect(JSON.parse((await query("list")).text).sharedRuntime).toBeUndefined();
      expect(JSON.parse((await sharedRename()).text).source).toBe("local-history");
      if (mismatch === "home" || mismatch === "account") expect(peer.methods).not.toContain("thread/read");
      expect(peer.methods).not.toContain("thread/name/set");
      expect(calls().filter(c => c.method === "thread/name/set")).toHaveLength(1);
    } finally { peer.close(); }
  });
  it("refuses a stale shared title without a local retry", async () => {
    const peer = await sharedFixture();
    try {
      peer.thread.name = "Changed by another client";
      await expect(sharedRename()).rejects.toThrow("Codex title changed during approval");
      expect(peer.methods).not.toContain("thread/name/set");
      expect(calls().some(c => c.method === "thread/name/set")).toBe(false);
    } finally { peer.close(); }
  });
  it.each(["lost-ack", "unsaved"])("never replays a shared rename with %s", async fault => {
    const peer = await sharedFixture();
    try {
      peer.drop = fault === "lost-ack";
      peer.persist = fault !== "unsaved";
      const result = await sharedRename();
      expect(result.ok).toBe(false);
      expect(JSON.parse(result.text).status).toBe("unverified");
      expect(peer.methods.filter(m => m === "thread/name/set")).toHaveLength(1);
      expect(calls().filter(c => c.method === "thread/name/set")).toHaveLength(0);
    } finally { peer.close(); }
  });

  it("renames once through the original RPC after approval, verifies the native name and refreshes an existing binding", async () => {
    await query("bind", "alpha");
    const rename = () => apps().control!({ application: "codex", action: "rename", title: "新标题", threadId: "alpha" }, parent, signal(), async details => details.previousTitle === "alpha project");
    const result = await rename();
    expect(result.ok).toBe(true);
    expect(JSON.parse(result.text)).toMatchObject({ status: "renamed", source: "local-history", desktopSync: "unverified" });
    expect((await query("bindings")).text).toContain("新标题");
    expect(state().threads.map((t: any) => t.name)).toEqual(["新标题", "beta project"]);
    expect((await rename()).ok).toBe(false);
    expect(calls().filter(c => c.method === "thread/name/set")).toHaveLength(1);
    expect(calls().some(c => ["thread/start", "thread/resume", "turn/start"].includes(c.method))).toBe(false);
  });

  it("rejects a stale approval and does not treat the preview as a verified rename", async () => {
    const request = { application: "codex", action: "rename", title: "preview", threadId: "alpha" } as const;
    await expect(apps().control!(request, parent, signal(), async () => {
      const data = state(); data.threads[0].name = "changed"; save(data); return true;
    })).rejects.toThrow(/changed/);
    const data = state(); data.threads[0].name = null; data.threads[0].preview = "preview"; save({ ...data, ignoreRename: true });
    expect(await apps().control!(request, parent, signal(), async () => true)).toMatchObject({ ok: false, text: expect.stringContaining("unverified") });
    expect(calls().filter(c => c.method === "thread/name/set")).toHaveLength(1);
  });

  it("queries every native source and pages history without loading or resuming conversations", async () => {
    const first = await readCodexConversations(cli, environment, { action: "list", limit: 1 }, signal());
    expect(first).toMatchObject({ threads: [{ id: "alpha", title: "alpha project" }], nextCursor: "1" });
    expect((await readCodexConversations(cli, environment, { action: "list", cursor: first.nextCursor, limit: 1 }, signal())).threads[0].id).toBe("beta");
    const read = await readCodexConversations(cli, environment, { action: "read", threadId: "alpha", limit: 1 }, signal());
    expect(read.turns).toEqual([{ id: "seed-2", status: "completed", messages: [{ role: "assistant", text: "seed answer" }] }]);
    expect((await readCodexConversations(cli, environment, { action: "read", threadId: "alpha", cursor: read.nextCursor, limit: 1 }, signal())).turns[0].messages[0].text).toBe("remember blue orchid");
    expect(calls().find(call => call.method === "thread/list").params).toMatchObject({ modelProviders: [], sourceKinds: expect.arrayContaining(["cli", "appServer"]) });
    expect(calls().some(call => ["thread/start", "thread/resume", "turn/start"].includes(call.method))).toBe(false);
  });

  it("lists primary Desktop chats by default and keeps subagents available to explicit queries, observation and CLI", async () => {
    const desktop = { application: "codex-desktop", action: "list" } as const;
    await readCodexConversations(cli, environment, desktop, signal());
    await readCodexConversations(cli, environment, { ...desktop, includeSubagents: true, cursor: "1" }, signal());
    await readCodexConversations(cli, environment, desktop, signal(), true);
    await query("list");
    const [main, ...all] = calls().filter(c => c.method === "thread/list").map(c => c.params);
    expect(main.sourceKinds).toEqual(["cli", "vscode", "exec", "appServer", "unknown"]);
    expect(all[0].cursor).toBe("1");
    for (const page of all) expect(page.sourceKinds).toEqual(expect.arrayContaining([...main.sourceKinds, "subAgent", "subAgentThreadSpawn", "subAgentOther"]));
    expect((await readCodexConversations(cli, environment, { application: desktop.application, action: "read", threadId: "beta" }, signal())).thread.id).toBe("beta");
  });

  it("retries an oversized read at the same thread and cursor with one turn and keeps the next cursor", async () => {
    const data = state();
    data.turns.alpha.push({ id: "newer", status: "completed", items: [] });
    save({ ...data, oversizedPages: ["full:20"] });
    const result = await readCodexConversations(cli, environment, { action: "read", threadId: "alpha", cursor: "1" }, signal());
    expect(result).toMatchObject({ nextCursor: "2", truncated: false, turns: [{ id: "seed-2", messages: [{ text: "seed answer" }] }] });
    expect(calls().filter(c => c.method === "thread/turns/list").map(c => c.params)).toMatchObject([
      { threadId: "alpha", cursor: "1", limit: 20, itemsView: "full" },
      { threadId: "alpha", cursor: "1", limit: 1, itemsView: "full" },
    ]);
    expect(calls().some(c => c.params?.includeTurns || c.method === "thread/resume")).toBe(false);
  });

  it.each([false, true])("marks oversized single-turn content as incomplete (summary too large: %s)", async missing => {
    save({ ...state(), oversizedPages: missing ? ["full:1", "summary:1"] : ["full:1"] });
    const page = await readCodexConversations(cli, environment, { action: "read", threadId: "alpha", limit: 1 }, signal());
    expect(page).toMatchObject({ truncated: true, nextCursor: "1", turns: [{ id: "seed-2", messages: missing ? [] : [{ text: "seed answer" }] }] });
    expect(page.unavailable).toBe(missing ? "turn-content-too-large" : undefined);
    const params = calls().filter(c => c.method === "thread/turns/list").map(c => c.params);
    expect(params.map(p => p.itemsView)).toEqual(missing ? ["full", "summary", "notLoaded"] : ["full", "summary"]);
    expect(params[1].deferImages).toBe(true);
  });

  it("supports older history readers and reports a truncated legacy page", async () => {
    save({ ...state(), legacy: true });
    expect(await readCodexConversations(cli, environment, { action: "read", threadId: "alpha", limit: 1 }, signal())).toMatchObject({ truncated: true, turns: [{ id: "seed-2" }] });
    await expect(readCodexConversations(cli, environment, { action: "read", threadId: "missing" }, signal())).rejects.toMatchObject({
      message: expect.stringContaining("could not read"), code: -32600,
    });
  });

  it("reports when an unusually long history message was clipped", async () => {
    const stored = state(); stored.turns.alpha[1].items[0].text = "a".repeat(20_000); save(stored);
    const result = await readCodexConversations(cli, environment, { action: "read", threadId: "alpha" }, signal());
    expect(result.truncated).toBe(true); expect(result.turns[0].messages[0].text).toHaveLength(16_000);
  });

  it("persists multiple bindings per Bot and continues the exact native thread with its original context", async () => {
    await query("bind", "alpha"); await query("bind", "beta");
    expect(JSON.parse((await query("bindings")).text).threads.map((thread: any) => thread.id)).toEqual(["alpha", "beta"]);
    const run = (task: string) => apps().run("codex", task, parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" });
    expect(await run("first continuation")).toMatchObject({ ok: true, text: expect.stringContaining("context:remember blue orchid") });
    expect(await run("second continuation")).toMatchObject({ ok: true, text: expect.stringContaining("first continuation") });
    expect(state().instructions).toBe("original persona");
    expect(state().turns.beta).toEqual([]);
    const resumes = calls().filter(call => call.method === "thread/resume");
    expect(resumes).toHaveLength(2);
    for (const call of resumes) {
      expect(call.params).toMatchObject({ threadId: "alpha", modelProvider: "fixture", excludeTurns: true });
      expect(call.params).not.toHaveProperty("developerInstructions"); expect(call.params.model).toBe("native-model");
      expect(call.home).toBe(environment.CODEX_HOME);
    }
    expect(calls().some(call => ["thread/start", "thread/inject_items", "thread/unarchive"].includes(call.method))).toBe(false);
    await query("unbind", "alpha");
    expect(JSON.parse((await query("bindings")).text).threads.map((thread: any) => thread.id)).toEqual(["beta"]);
    expect(state().turns.alpha).toHaveLength(4);
    await expect(run("unbound")).rejects.toThrow("Bind this exact");
  });

  it("rejects a different project for the same ID during binding, dispatch and concurrent rebinding", async () => {
    const prepared = await query("bind", "alpha");
    const stored = state();
    stored.threads[0].cwd = environment.CODEX_HOME;
    save(stored);
    await expect(query("bind", "alpha")).rejects.toThrow(/project changed/i);
    await expect(select({ threadId: "alpha" })).rejects.toThrow(/project changed/i);
    await query("unbind", "alpha");
    await query("bind", "alpha");
    await expect(select({ threadId: "alpha", boundCwd: prepared.boundCwd })).rejects.toThrow(/project changed/i);
    expect(calls().some(call => ["thread/resume", "turn/start"].includes(call.method))).toBe(false);
  });

  const select = (target: { threadId?: string; boundCwd?: string; create?: true; projectPath?: string; model?: string; effort?: string }) =>
    apps().run("codex", "selected task", parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, target);
  const models = [
    { id: "native-model", isDefault: true, supportedReasoningEfforts: ["low"] },
    { id: "display-id", model: "next-model", supportedReasoningEfforts: [{ reasoningEffort: "high" }, { reasoningEffort: "persistent" }] },
    { id: "hidden", hidden: true }, { id: "other::model" },
  ];

  it("checks later catalog pages and refuses a repeated cursor", async () => {
    const pages = await codexNativeModels(async (_, params: any) => params.cursor
      ? { data: [models[1]] } : { data: [models[0]], nextCursor: "more" });
    expect(pages.map(row => row.model)).toEqual(["native-model", "next-model"]);
    await expect(codexNativeModels(async () => ({ data: [], nextCursor: "same" }))).rejects.toThrow("incomplete");
  });

  it("keeps a successful turn separate from delayed history without creating a replacement", async () => {
    save({ ...state(), allowCreate: true, hideHistory: true, models });
    const result = await select({ create: true, projectPath: scratch, model: "next-model" });
    expect(result.ok, result.text).toBe(true);
    expect(JSON.parse(result.text).createdConversation).toMatchObject({ history: "unverified", desktopSync: "unverified" });
    expect(calls().filter(c => c.method === "thread/start")).toHaveLength(1);
    expect(calls().filter(c => c.method === "turn/start")).toHaveLength(1);
  });

  it("keeps native auth and instructions for creation and delegates without adding temporary history", async () => {
    save({ ...state(), allowCreate: true, models });
    writeFileSync(join(environment.CODEX_HOME, "auth.json"), JSON.stringify({ OPENAI_API_KEY: "fixture" }));
    writeFileSync(join(environment.CODEX_HOME, "AGENTS.md"), "temporary test instructions");
    const persistent = await select({ create: true, projectPath: scratch });
    expect(persistent.ok, persistent.text).toBe(true);
    expect(JSON.parse(persistent.text).createdConversation.history).toBe("verified");
    const before = state().threads.length;
    const result = await apps().run("codex", "one-off", parent, signal(), async () => ({ behavior: "allow" }));
    expect(result.ok, result.text).toBe(true);
    const starts = calls().filter(c => c.method === "thread/start");
    expect(starts.map(c => c.params.ephemeral)).toEqual([false, true]);
    for (const start of starts) {
      expect(start.home).toBe(environment.CODEX_HOME);
      expect(start.params.threadSource).toBe("user");
      expect(start.params).not.toHaveProperty("approvalsReviewer");
    }
    expect(state().threads.length).toBe(before);
  });

  it("lists selectable native IDs and creates a persistent conversation with the requested options", async () => {
    save({ ...state(), allowCreate: true, models });
    const catalog = await apps().conversations!({ application: "codex", action: "models" }, parent, signal());
    expect(JSON.parse(catalog.text).models).toEqual([
      { model: "native-model", isDefault: true, efforts: ["low"] },
      { model: "next-model", isDefault: false, efforts: ["high", "persistent"] },
    ]);
    expect(calls().some(call => call.method.startsWith("thread/"))).toBe(false);
    const result = await select({ create: true, projectPath: scratch, model: "next-model", effort: "persistent" });
    expect(result.ok, result.text).toBe(true);
    const created = JSON.parse(result.text).createdConversation;
    expect(created).toMatchObject({ configuredModel: "next-model", requestedEffort: "persistent", history: "verified", desktopSync: "unverified" });
    expect(calls().find(call => call.method === "thread/start").params).toMatchObject({ model: "next-model", modelProvider: "fixture", ephemeral: false, cwd: created.projectPath });
    expect(calls().find(call => call.method === "turn/start").params).toMatchObject({ threadId: created.id, model: "next-model", effort: "persistent" });
  });

  it("changes the next idle turn and reads back its persisted model on the next effort-only continuation", async () => {
    save({ ...state(), models });
    await query("bind", "alpha");
    expect((await select({ threadId: "alpha", model: "next-model" })).ok).toBe(true);
    expect((await select({ threadId: "alpha", effort: "high" })).ok).toBe(true);
    expect(calls().filter(c => c.method === "thread/resume").map(c => c.params.model)).toEqual(["next-model", "next-model"]);
    const turns = calls().filter(c => c.method === "turn/start");
    expect(turns[0].params).not.toHaveProperty("effort");
    expect(turns[1].params).toMatchObject({ threadId: "alpha", effort: "high" });
    expect(state().threads[1].model).toBe("native-model");
    expect(state().instructions).toBe("original persona");
    expect(calls().some(c => c.method === "thread/start")).toBe(false);
  });

  it("rejects unavailable models, unsupported levels and provider or model substitutions before submission", async () => {
    await query("bind", "alpha");
    await expect(apps().run("claude", "test", parent, signal(), async () => ({ behavior: "deny" }), undefined, undefined,
      { threadId: "alpha", model: "next-model" })).rejects.toThrow("new or existing Codex");
    await expect(select({ model: "next-model" })).rejects.toThrow("new or existing Codex");
    save({ ...state(), models });
    for (const options of [{ model: "hidden" }, { model: "other::model" }, { effort: "high" }]) {
      expect((await select({ threadId: "alpha", ...options })).ok).toBe(false);
    }
    expect(calls().some(c => c.method === "thread/resume")).toBe(false);
    for (const mismatch of [{ returnProvider: "other" }, { returnProvider: "fixture", returnModel: "native-model" }]) {
      save({ ...state(), ...mismatch });
      const result = await select({ threadId: "alpha", model: "next-model" });
      expect(result).toMatchObject({ ok: false, text: expect.stringContaining("did not confirm") });
    }
    expect(calls().some(c => ["thread/start", "turn/start"].includes(c.method))).toBe(false);
  });

  it("never replays the first selected turn after losing its acknowledgement", async () => {
    save({ ...state(), models, allowCreate: true, dropAck: true });
    expect((await select({ create: true, projectPath: scratch, model: "next-model" })).ok).toBe(false);
    expect(calls().filter(c => c.method === "thread/start" || c.method === "turn/start")).toHaveLength(2);
  });

  it("isolates Bot bindings, history homes and connection state before dispatch", async () => {
    await query("bind", "alpha");
    const run = (turn = parent) => apps().run("codex", "must not run", turn, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" });
    await expect(run({ ...parent, botId: crypto.randomUUID() })).rejects.toThrow("Bind this exact");
    const original = environment.CODEX_HOME; environment.CODEX_HOME = join(scratch, "other-home");
    await expect(run()).rejects.toThrow("Bind this exact"); environment.CODEX_HOME = original;
    configs.codex.cliConnected = false; await expect(run()).rejects.toThrow("not connected"); configs.codex.cliConnected = true;
    await expect(query("list", undefined, { ...parent, guestConfined: true })).rejects.toThrow("confined");
    expect(calls().some(call => call.method === "turn/start")).toBe(false);
  });

  it.each([
    ["writerBusy", ["writerBusy"]],
    ["archived", ["archived"]],
    ["dropAck", ["submitted"]],
    ["failTurn", ["submitted", "failed"]],
  ] as const)("reports the dispatch boundary for %s without replay", async (mode, expected) => {
    await query("bind", "alpha");
    save({ ...state(), [mode]: true });
    const stages: string[] = [];
    const result = await apps().run("codex", "check", { ...parent, onCodexDispatch: stage => stages.push(stage) },
      signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" });
    expect(result.ok).toBe(false);
    expect(stages).toEqual(expected);
    expect(calls().filter(c => c.method === "thread/resume")).toHaveLength(1);
    expect(calls().filter(c => c.method === "turn/start")).toHaveLength(mode === "writerBusy" || mode === "archived" ? 0 : 1);
    expect(calls().some(c => c.method === "thread/unarchive")).toBe(false);
    expect(calls().some(c => c.method === "thread/start")).toBe(false);
  });

  it("refuses busy threads and never creates a replacement when a bound native resume fails", async () => {
    const value = state(); value.threads[0].status = { type: "active" }; save(value);
    const stages: string[] = [];
    await expect(query("bind", "alpha", { ...parent, onCodexDispatch: stage => stages.push(stage) })).rejects.toThrow("busy");
    expect(stages).toEqual(["busy"]);
    value.threads[0].status = { type: "idle" }; save(value); await query("bind", "alpha");
    save({ ...state(), refuseResume: true });
    const result = await apps().run("codex", "must not run", parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" });
    expect(result.ok).toBe(false);
    expect(calls().some(call => ["thread/start", "turn/start", "thread/unarchive"].includes(call.method))).toBe(false);
  });

  it("keeps history readable but refuses to guess the original model on an older Codex", async () => {
    const stored = state(); delete stored.threads[0].model; save(stored);
    expect((await query("read", "alpha")).ok).toBe(true);
    await expect(query("bind", "alpha")).rejects.toThrow("original model");
  });

  it("does not resend a native continuation whose acknowledgement was lost", async () => {
    await query("bind", "alpha"); save({ ...state(), dropAck: true });
    const result = await apps().run("codex", "accepted but not acknowledged", parent, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" });
    expect(result).toMatchObject({ ok: false, text: expect.stringContaining("did not resend") });
    expect(calls().filter(call => call.method === "turn/start")).toHaveLength(1);
    expect(state().turns.alpha).toHaveLength(3);
  });

  it("locks a native conversation across Bots, interrupts it, and releases the lock", async () => {
    await query("bind", "alpha"); const other = { ...parent, botId: crypto.randomUUID() }; await query("bind", "alpha", other);
    save({ ...state(), hang: true });
    const abort = new AbortController();
    const pending = apps().run("codex", "wait", parent, abort.signal, async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" });
    try {
      await expect.poll(() => calls().some(call => call.method === "turn/start")).toBe(true);
      await expect(apps().run("codex", "competing", other, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" })).rejects.toThrow("already running");
    } finally { abort.abort(); await pending; }
    save({ ...state(), hang: false });
    expect((await apps().run("codex", "after cancellation", other, signal(), async () => ({ behavior: "allow" }), undefined, undefined, { threadId: "alpha" })).ok).toBe(true);
  });
});
