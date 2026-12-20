import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { createWorkBuddyCoding } from "./workbuddy-coding.ts";
import { WorkBuddyBridgeError } from "./workbuddy-bridge.ts";
import { createPeerCoding } from "./peer-coding.ts";
import { removeTempDir } from "../testing/cleanup.ts";

const directories: string[] = [];
afterEach(async () => { for (const directory of directories.splice(0)) await removeTempDir(directory); });
const directory = () => { const value = mkdtempSync(join(tmpdir(), "aibot-coding-read-")); directories.push(value); return value; };
const toolScope = { deny: ["native:run_cli", "native:coding_session_control"] };

test.each(["timeout", "restart", "login", "protocol"] as const)("WorkBuddy %s before creation is explicitly not sent", async problem => {
  const control = { ensure: vi.fn().mockRejectedValue(new WorkBuddyBridgeError(problem)), access: vi.fn() };
  const dataDir = directory(), local: any = { allowed: () => true, control };
  const app = createWorkBuddyCoding({ local, dataDir, bot: id => ({ id }) });
  const result = await app.run("workbuddy-desktop", "Hello", { botId: "reader" } as any, new AbortController().signal,
    vi.fn(), undefined, undefined, { create: true, projectPath: dataDir });
  expect(result.ok).toBe(false);
  expect(JSON.parse(result.text)).toMatchObject({ status: "not-sent", stage: "desktop-connect", problem });
  expect(control.ensure).toHaveBeenCalledOnce();
  expect(control.access).not.toHaveBeenCalled();
});

test("WorkBuddy original status needs read access but no binding or run permission", async () => {
  const requests: string[] = [], approve = vi.fn(); let readable = true;
  const local: any = { allowed: () => readable, history: () => [{ id: "known-chat", cwd: "C:/fixture", title: "Known" }], control: {
    state: () => ({ connected: true }), ensure: vi.fn(), access: (_signal: unknown, check: () => void) => { check(); return { revision: "fixture", identity: "owned", assert: check,
      request: async (method: string) => { check(); requests.push(method); return { processing: true, turnId: "original-turn" }; } }; },
  } };
  const dataDir = directory(); writeFileSync(join(dataDir, "workbuddy-chats.json"), "invalid saved bookmark");
  const app = createWorkBuddyCoding({ local, dataDir, bot: id => ({ id, toolScope }) });
  const query = { application: "workbuddy-desktop", action: "status", threadId: "known-chat" } as const;
  expect(JSON.parse((await app.control!(query, { botId: "reader" } as any, new AbortController().signal, approve)).text)).toMatchObject({ processing: true });
  expect(requests).toEqual(["inspect"]); expect(approve).not.toHaveBeenCalled();
  readable = false;
  await expect(app.control!(query, { botId: "reader" } as any, new AbortController().signal, approve)).rejects.toThrow("cannot use");
});

test.each(["qoder-cn-desktop", "trae-cn-desktop"] as const)("%s status does not need a binding or write grant", async application => {
  const requests: string[] = [], approve = vi.fn();
  const host: any = { allowed: () => true, connections: { [application]: { ensure: vi.fn(), access: (_signal: unknown, check: () => void) => {
    check(); return { revision: "fixture", account: "fixture", identity: "owned", assert: check, request: async (method: string) => {
      check(); requests.push(method); return { id: "known-chat", project: "C:/fixture", title: "Known", status: "running", turnId: "original-turn" };
    } };
  } } } };
  const dataDir = directory(); writeFileSync(join(dataDir, "desktop-peer-chats.json"), "invalid saved bookmark");
  const app = createPeerCoding({ host, dataDir, bot: id => ({ id, toolScope }) });
  const result = await app.control!({ application, action: "status", threadId: "known-chat" }, { botId: "reader" } as any, new AbortController().signal, approve);
  expect(JSON.parse(result.text)).toMatchObject({ status: "running", turnId: "original-turn" });
  expect(requests.every(method => method === "inspect")).toBe(true); expect(approve).not.toHaveBeenCalled();
});

test.each(["workbuddy-desktop", "qoder-cn-desktop", "trae-cn-desktop"] as const)("%s does not cancel a turn that ended during confirmation", async application => {
  const requests: string[] = [], state = { id: "known-chat", project: "C:/fixture", title: "Known", status: "running", processing: true, turnId: "same-turn" };
  const access = (_signal: unknown, check: () => void) => { check(); return { revision: "fixture", account: "fixture", identity: "owned", assert: check,
    request: async (method: string) => { check(); requests.push(method); return { ...state }; } }; };
  const deps = { dataDir: directory(), bot: (id: string) => ({ id }) };
  const app = application === "workbuddy-desktop" ? createWorkBuddyCoding({ ...deps, local: { allowed: () => true,
    history: () => [{ id: state.id, cwd: state.project, title: state.title }], control: { state: () => ({ connected: true }), ensure: vi.fn(), access } } as any })
    : createPeerCoding({ ...deps, host: { allowed: () => true, connections: { [application]: { ensure: vi.fn(), access } } } as any });
  const parent = { botId: "manager" } as any, signal = new AbortController().signal;
  const before = JSON.parse((await app.control!({ application, action: "status", threadId: state.id }, parent, signal, vi.fn())).text);
  const result = await app.control!({ application, action: "interrupt", threadId: state.id, sessionKey: before.sessionKey, runtimeKey: before.runtimeKey }, parent, signal,
    async () => { state.processing = false; state.status = "idle"; return true; }).catch(error => ({ ok: false, text: String(error) }));
  expect(result.ok).toBe(false); expect(requests.every(method => method === "inspect")).toBe(true);
});
