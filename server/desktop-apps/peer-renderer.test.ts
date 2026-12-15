import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";
import { expect, test, vi } from "vitest";
import { QODER_RENDERER } from "./qoder-renderer.ts";
import { TRAE_RENDERER } from "./trae-renderer.ts";

function qoder(version = "0.6.9") {
  let account = "owner", phase = "running", active: string | undefined;
  const session = { authorityEndpointId: "local", sessionId: "native" }, id = JSON.stringify(session);
  const summary = { session, title: "Original", workingDirectory: "C:\\project", model: "original-model", state: "ready" };
  const native = vi.fn(async (value: any) => {
    let result: unknown;
    switch (value.method) {
      case "system.describe": result = { endpointId: "local", productId: "qoder-cn" }; break;
      case "chatSessions.list": result = { items: [summary], nextCursor: "next" }; break;
      case "chatSessions.readSummary": if (value.input.session.sessionId !== "native") throw new Error("wrong chat"); result = summary; break;
      case "chatSessions.readHistory": result = { messages: [{ id: "a", role: "assistant", turnId: active ?? "turn", text: "Our result", content: [] }, { id: "other", role: "assistant", turnId: "foreign", text: "Not our result" }], hasMoreBefore: true, beforeCursor: "older" }; break;
      case "chatSessions.readControl": result = { runtimeState: phase, agentId: "native-agent", activeTurn: active ? { turnId: active } : null, inputStatus: value.input.inputId ? { inputId: value.input.inputId, turnId: "turn", turnStatus: phase } : undefined, pendingInteractions: [] }; break;
      case "chatSessions.submitRich": active = "turn"; result = { inputId: value.input.inputId, disposition: "started", turnId: "turn" }; break;
      case "chatSessions.interrupt": active = undefined; result = { status: "interrupted" }; break;
      case "chatSessions.rename": summary.title = value.input.title; result = summary; break;
      case "chatSessions.delete": result = { session, state: "deleted" }; break;
      case "workspaces.list": result = { items: [{ workspaceId: "project", rootPaths: [summary.workingDirectory], source: { kind: "local" } }] }; break;
      case "agents.list": result = { agents: [{ agentId: "default", name: "Qoder" }] }; break;
      default: throw new Error(value.method);
    }
    return { ok: true, value: result };
  });
  const page = { crypto: { randomUUID }, URL, qoderDesktop: { getPlatformInfo: async () => ({ application: { version } }), getAuthState: async () => ({ status: account ? "signed-in" : "signed-out", user: { id: account, token: "native-secret" } }), applicationInvoke: native } };
  const run = runInNewContext(`(${QODER_RENDERER})`, page);
  return { page, summary, native, id, active: (value: string) => { active = value; }, account: (value: string) => { account = value; }, phase: (value: string) => { phase = value; }, call: (operation: string, args = {}) => run({ operation, args: { sessionId: id, project: summary.workingDirectory, jobId: "ours", ...args }, key: "fixture-key", account: "owner", version }) };
}
test.each(["0.6.9", "0.6.10", "0.7.0"])("Qoder %s verifies native metadata and read-only methods instead of a version whitelist", async version => {
  const f = qoder(version);
  expect(await f.call("probe")).toEqual({ account: "owner", authority: "local", version });
  expect(await f.call("list")).toMatchObject({ threads: [{ id: f.id, title: "Original" }] });
  expect(f.native.mock.calls.every(([input]) => ["system.describe", "chatSessions.list"].includes(input.method))).toBe(true);
});
test.each(["getPlatformInfo", "getAuthState", "applicationInvoke"])("Qoder rejects a missing %s before invoking a native method", async field => {
  const f = qoder(); (f.page.qoderDesktop as any)[field] = {};
  await expect(f.call("probe")).rejects.toThrow("AIBOT_PEER_protocol");
  expect(f.native).not.toHaveBeenCalled();
});
test("Qoder waits for its preload to appear without accepting an incomplete bridge", async () => {
  const f = qoder(), api = f.page.qoderDesktop; delete (f.page as any).qoderDesktop;
  await expect(f.call("probe")).rejects.toThrow("still starting"); expect(f.native).not.toHaveBeenCalled();
  f.page.qoderDesktop = api; expect(await f.call("probe")).toMatchObject({ account: "owner" });
});
test("Qoder distinguishes sign-out, account drift and a stale native version", async () => {
  const f = qoder(); f.account("");
  await expect(f.call("probe")).rejects.toThrow("AIBOT_PEER_login");
  f.account("other"); await expect(f.call("probe")).rejects.toThrow("AIBOT_PEER_account");
  f.account("owner"); f.page.qoderDesktop.getPlatformInfo = async () => ({ application: { version: "0.6.8" } });
  await expect(f.call("probe")).rejects.toThrow("AIBOT_PEER_changed");
  expect(f.native).not.toHaveBeenCalled();
});
test("Qoder rejects unfamiliar auth responses as protocol changes rather than asking for another login", async () => {
  const f = qoder(); f.page.qoderDesktop.getAuthState = async () => ({ status: "unrecognized", user: { id: "owner", token: "native-secret" } });
  await expect(f.call("probe")).rejects.toThrow("AIBOT_PEER_protocol");
  f.page.qoderDesktop.getAuthState = async () => ({ status: "signed-in", user: { id: "", token: "native-secret" } });
  await expect(f.call("probe")).rejects.toThrow("AIBOT_PEER_protocol"); expect(f.native).not.toHaveBeenCalled();
});
test("Qoder projects native identities and history pages without credentials", async () => {
  const f = qoder(); expect(await f.call("probe")).toEqual({ account: "owner", authority: "local", version: "0.6.9" });
  expect(await f.call("list")).toMatchObject({ threads: [{ id: f.id, model: "original-model" }], nextCursor: "next" });
  const result = await f.call("read"); expect(result.messages[0].text).toBe("Our result"); expect(result.nextCursor).toBe("older"); expect(JSON.stringify(result)).not.toContain("native-secret");
});
test("Qoder retains native model/agent and exactly correlates our input/turn", async () => {
  const f = qoder(); expect(await f.call("start", { message: "Only analyze" })).toMatchObject({ accepted: true, turnId: "turn" });
  const value = f.native.mock.calls.find(([value]) => value.method === "chatSessions.submitRich")![0];
  expect(value.input).toMatchObject({ agentId: "native-agent", inputSource: "peer_control", newSession: false }); expect(value.input).not.toHaveProperty("model"); expect(value.input).not.toHaveProperty("permissionMode");
  f.phase("completed"); expect(await f.call("poll")).toMatchObject({ phase: "completed", text: "Our result" }); await expect(f.call("start", { message: "Do not replay" })).rejects.toThrow();
});
test("Qoder refuses wrong accounts, projects, endpoints and busy chats", async () => {
  const f = qoder(); await expect(f.call("read", { project: "C:\\other" })).rejects.toThrow(); await expect(f.call("read", { sessionId: JSON.stringify({ authorityEndpointId: "foreign", sessionId: "native" }) })).rejects.toThrow();
  f.summary.state = "running"; await expect(f.call("start", { message: "No" })).rejects.toThrow("busy"); f.account("other"); await expect(f.call("probe")).rejects.toThrow();
});
test("Qoder creates in registered local projects and never stops another turn", async () => {
  const f = qoder(); expect(await f.call("create")).toMatchObject({ workspace: { endpointId: "local", workspaceId: "project" }, newSession: true });
  await expect(f.call("create", { project: "C:\\missing" })).rejects.toThrow("Open this project"); await f.call("start", { message: "Only analyze" }); f.active("another"); expect(await f.call("cancel")).toMatchObject({ requested: false }); expect(f.native.mock.calls.some(([value]) => value.method === "chatSessions.interrupt")).toBe(false);
});
test("Qoder reads its native deletion state rather than assuming a boolean receipt", async () => {
  const f = qoder(); expect(await f.call("delete")).toEqual({ deleted: true, state: "deleted" });
});
test("Qoder message segments preserve their identity and never silently switch pages", async () => {
  const f = qoder(); expect(await f.call("read", { messageId: "a", textOffset: 4 })).toMatchObject({ messages: [{ id: "a", text: "result", textOffset: 4, totalChars: 10, nextTextOffset: null }] });
  await expect(f.call("read", { messageId: "absent", textOffset: 1 })).rejects.toThrow("same original cursor");
});

function trae(version = "3.4.25") {
  let account = "owner", status = "finished", latest = "user-old", done = false;
  const row = { chat_session_id: "native", user_id: account, env: "local", title: "Original", workspace_path: "C:\\project", status: "finished" };
  const api = { getSession: vi.fn(async () => ({ code: 0, data: { ...row, status } })), listSessions: vi.fn(async () => ({ code: 0, data: { items: [row], next_page_token: "next" } })),
    getMessages: vi.fn(async () => ({ code: 0, data: { items: [{ message_id: latest, role: "user", message_index: 10 }, { message_id: "reply", role: "assistant", reply_to_message_id: "our-user", content: "Our answer", status: done ? "completed" : "running", chat_end_time: done ? 1000 : undefined }, { message_id: "foreign", role: "assistant", reply_to_message_id: "foreign", content: "Not our result", status: "completed", chat_end_time: 1000 }], next_page_token: "older" } })), stopSession: vi.fn(async () => ({ code: 0 })) };
  const core = { chatApi: api, refreshSession: vi.fn(async () => {}), readModelSelection: vi.fn(() => ({ modelName: "original-model" })), sendMessage: vi.fn(async (_value: any, _guard: any) => { latest = "our-user"; return { userMessageId: latest }; }), createSession: vi.fn(async () => "new-native"), projectApi: { listProjects: vi.fn(async () => ({ code: 0, data: { items: [{ project_id: "project", workspace_folders: [row.workspace_path] }] } })) }, renameSession: vi.fn(async (_id, title) => { row.title = title; return true; }), deleteSession: vi.fn(async () => true) };
  const stores = { userStore: { currentUser: { get: () => ({ userId: account, token: "native-secret" }) } }, sessionStore: { sessionById: { get: () => ({ mode: "code", env: "local", status }) } }, streamStore: { contextBySessionId: { get: () => undefined } }, streamDomainService: { createUserMessage: vi.fn(value => ({ ...value, messageId: "temporary" })) } };
  const native = vi.fn(async (channel: string): Promise<any> => channel.endsWith("refreshServerData") ? { serverTimeInfo: { serverTime: Date.now(), lastSyncTime: Date.now() } } : { status: 200, data: { enable: true, checked_in: false, credits: 50 } });
  const factories: Record<string, Function> = {
    "new-services": (_module: unknown, exports: unknown, loader: any) => loader.d(exports, { chatSessionService: () => core }),
    "new-stores": (_module: unknown, exports: unknown, loader: any) => loader.d(exports, { userStore: () => stores.userStore, sessionStore: () => stores.sessionStore, streamStore: () => stores.streamStore, streamDomainService: () => stores.streamDomainService }),
  };
  const require = vi.fn((id: number | string) => {
    if (id === "new-services" || version === "3.4.25" && id === 86523) return { chatSessionService: core };
    if (id === "new-stores" || version === "3.4.25" && id === 66204) return stores;
    throw new Error("Unexpected native module initialization");
  });
  if (version !== "3.4.25") Object.assign(require, { m: factories });
  const page = { URL, Intl, Date, vscode: { ipcRenderer: { invoke: native }, context: { configuration: () => ({ workspace: { uri: { scheme: "file", path: "/C:/project" } } }) } }, _VSCODE_PRODUCT_JSON: { appVersion: version }, location: { href: "vscode-file://vscode-app/C:/Trae/resources/app/out/vs/code/electron-browser/workbench/workbench.html" }, fixtureNative: { __webpack_require__: require } };
  const expression = TRAE_RENDERER.replace("await load(nativeUrl.href)", "root.fixtureNative");
  if (expression === TRAE_RENDERER) throw new Error("Native module import changed; update the isolated fixture explicitly.");
  const run = runInNewContext(`(${expression})`, page);
  return { row, core, api, native, require, factories, page, account: (value: string) => { account = value; }, status: (value: string) => { status = value; }, done: () => { done = true; status = "finished"; }, latest: (value: string) => { latest = value; }, call: (operation: string, args = {}) => run({ operation, args: { sessionId: "native", project: row.workspace_path, jobId: "ours", ...args }, key: "fixture-key", account: "owner", version }) };
}
test.each(["3.4.33", "3.4.34"])("TRAE %s discovers initialized services without fixed module IDs", async version => {
  const f = trae(version);
  f.factories.unrelated = () => ({ chatSessionService: "not an export getter" });
  expect(await f.call("probe")).toEqual({ account: "owner", version });
  expect(await f.call("list")).toMatchObject({ threads: [{ id: "native", title: "Original" }], nextCursor: "next" });
  const read = await f.call("read"); expect(read.nextCursor).toBe("older"); expect(read.messages.map((message: any) => message.id)).toEqual(["user-old", "reply", "foreign"]);
  expect(await f.call("create")).toEqual({ sessionId: "new-native" });
  expect(await f.call("start", { message: "Only analyze" })).toMatchObject({ accepted: true, turnId: "our-user" });
  expect(f.core.sendMessage.mock.calls[0][0]).not.toHaveProperty("modelOverride");
  expect(await f.call("cancel")).toMatchObject({ requested: true, status: "stop-requested" });
  f.done(); expect(await f.call("poll")).toMatchObject({ phase: "completed", text: "Our answer" });
  expect(await f.call("rename", { title: "Updated native title" })).toMatchObject({ title: "Updated native title" });
  expect(await f.call("delete")).toEqual({ deleted: true });
  expect(f.require.mock.calls.map(([id]) => id)).toEqual(["new-services", "new-stores"]);
});
test("TRAE rejects ambiguous exports, missing APIs and wrong window versions before native work", async () => {
  const ambiguous = trae("3.4.33"); ambiguous.factories.duplicate = ambiguous.factories["new-services"];
  await expect(ambiguous.call("probe")).rejects.toThrow("AIBOT_PEER_protocol"); expect(ambiguous.require).not.toHaveBeenCalled();
  const missing = trae("3.4.33"); delete (missing.core as any).renameSession;
  await expect(missing.call("list")).rejects.toThrow("AIBOT_PEER_protocol"); expect(missing.api.listSessions).not.toHaveBeenCalled();
  const wrong = trae("3.4.33"); wrong.page._VSCODE_PRODUCT_JSON.appVersion = "3.4.34";
  await expect(wrong.call("probe")).rejects.toThrow("AIBOT_PEER_protocol"); expect(wrong.require).not.toHaveBeenCalled();
});
test("TRAE distinguishes missing login from account drift without reading chats", async () => {
  const f = trae("3.4.33"); f.account(""); await expect(f.call("probe")).rejects.toThrow("AIBOT_PEER_login");
  f.account("other-owner"); await expect(f.call("probe")).rejects.toThrow("AIBOT_PEER_account");
  expect(f.api.listSessions).not.toHaveBeenCalled(); expect(f.core.sendMessage).not.toHaveBeenCalled();
});
test("TRAE waits for native bootstrap metadata instead of reporting a version mismatch", async () => {
  const f = trae("3.4.33"); f.page._VSCODE_PRODUCT_JSON.appVersion = undefined as any;
  await expect(f.call("probe")).rejects.toThrow("still initializing"); expect(f.require).not.toHaveBeenCalled();
  f.page._VSCODE_PRODUCT_JSON.appVersion = "3.4.33"; expect(await f.call("probe")).toMatchObject({ version: "3.4.33" });
});
test("TRAE reads the current sandbox preload product configuration without a Node product global", async () => {
  const f = trae("3.4.33"); f.page._VSCODE_PRODUCT_JSON.appVersion = undefined as any;
  const configuration = f.page.vscode.context.configuration;
  f.page.vscode.context.configuration = () => ({ ...configuration(), product: { appVersion: "3.4.33" } });
  expect(await f.call("probe")).toEqual({ account: "owner", version: "3.4.33" });
  expect(await f.call("list")).toMatchObject({ nextCursor: "next" });
});
test("TRAE uses initialized native APIs and paginates without exporting auth", async () => {
  const f = trae(); expect(await f.call("list")).toMatchObject({ nextCursor: "next", threads: [{ id: "native" }] }); const read = await f.call("read"); expect(read.nextCursor).toBe("older"); expect(JSON.stringify(read)).not.toContain("native-secret");
});
test("TRAE follows native model/rules and correlates exact parent messages", async () => {
  const f = trae(); expect(await f.call("start", { message: "Only analyze" })).toMatchObject({ accepted: true, turnId: "our-user" }); expect(f.core.sendMessage.mock.calls[0][0]).not.toHaveProperty("modelOverride"); expect(f.core.sendMessage.mock.calls[0][0]).not.toHaveProperty("permissionProfileId");
  expect(await f.call("poll")).toMatchObject({ phase: "running", text: "Our answer" }); f.done(); expect(await f.call("poll")).toMatchObject({ phase: "completed" });
});
test("TRAE rejects busy/foreign/remote chats and a changed cancel target", async () => {
  const f = trae(); f.status("running"); await expect(f.call("start", { message: "No" })).rejects.toThrow("busy"); f.status("finished"); await f.call("start", { message: "Only analyze" }); f.latest("foreign"); expect(await f.call("cancel")).toMatchObject({ requested: false }); expect(f.api.stopSession).not.toHaveBeenCalled();
  f.row.env = "remote"; await expect(f.call("read")).rejects.toThrow(); f.row.env = "local"; f.account("someone-else"); await expect(f.call("probe")).rejects.toThrow();
});
test("TRAE uses native check-in identity and refuses a mismatched daily period", async () => {
  const f = trae(); expect(await f.call("checkin-status")).toMatchObject({ account: "owner", data: { credits: 50 } }); expect(f.native).toHaveBeenCalledWith("vscode:sandbox::main-invoke-fetchCheckinCreditsStatus");
  await expect(f.call("checkin-claim", { expectedPeriod: "2000-01-01" })).rejects.toThrow("period"); expect(f.native.mock.calls.some(([channel]) => channel.endsWith("claimCheckinCredits"))).toBe(false);
});
test("TRAE refuses to send another project's chat through the current IDE context", async () => {
  const f = trae(); f.row.workspace_path = "C:\\other"; await expect(f.call("start", { message: "No" })).rejects.toThrow("original project"); expect(f.core.sendMessage).not.toHaveBeenCalled();
});
test("TRAE can read a single message segment and rejects an ID outside this page", async () => {
  const f = trae(); expect(await f.call("read", { messageId: "reply", textOffset: 4 })).toMatchObject({ messages: [{ id: "reply", text: "answer", textOffset: 4, nextTextOffset: null }] });
  await expect(f.call("read", { messageId: "absent", textOffset: 1 })).rejects.toThrow("same original cursor");
});
test("TRAE uses the native server clock instead of the host's calendar day", async () => {
  const f = trae(), time = Date.now() + 86400000;
  const period = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Shanghai", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(time));
  f.native.mockImplementation(async channel => channel.endsWith("refreshServerData") ? { serverTimeInfo: { serverTime: time, lastSyncTime: Date.now() } } : { status: 200, beijingDayKey: period, data: { enable: true, checked_in: false, credits: 50 } });
  expect(await f.call("checkin-status")).toMatchObject({ period }); expect(await f.call("checkin-claim", { expectedPeriod: period })).toMatchObject({ period, confirmed: true });
});
