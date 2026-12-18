import { runInNewContext } from "node:vm";
import { expect, test, vi } from "vitest";
import { CODEAI_WINDOW, type WindowAction } from "./codeai-window.ts";

const origin = "http://127.0.0.1:38271", project = "C:/my project";
const chat = { id: "chat", project, kind: "sync" as const };
function fixture() {
  const upsertSession = vi.fn((row: any) => store.sessions.push(row));
  const store = { sessions: [] as any[], upsertSession };
  const current = { projectPath: project, setProjectPath: vi.fn() };
  const rows = [{ id: chat.id, projectPath: project, messageCount: 2 }];
  const getSessions = vi.fn(async () => ({ sessions: rows }));
  const openSession = vi.fn(async () => true);
  const location = { href: origin + "/?win=1" };
  const storage = new Map<string, string>();
  const state = (value: unknown) => ({ getState: () => value, getInitialState: () => value, subscribe: vi.fn() });
  const api = { renamedHistory: state(store), projectV2: state(current), client: { getSessions, getSessionMessages: vi.fn() } };
  const assets = [{ href: origin + "/assets/index-newBuild_23.js" }];
  const performance = { getEntriesByName: vi.fn(() => [{}] as object[]) };
  const multiWindow = { openSession: openSession as unknown };
  const load = vi.fn(async (_url: string) => api);
  const request = runInNewContext("(" + CODEAI_WINDOW.replace("import(asset)", "load(asset)") + ")", {
    URL, load, performance, location, setTimeout, clearTimeout, document: { head: { querySelectorAll: () => assets } },
    window: { sessionStorage: { getItem: (key: string) => storage.get(key) ?? null }, codeaiElectron: { isElectron: true, multiWindow } },
  }) as (action: WindowAction & { origin: string }) => Promise<unknown>;
  return { store, current, rows, getSessions, openSession, location, storage, assets, performance, load, api, multiWindow, request: (event: WindowAction) => request({ ...event, origin }) };
}

test("CodeAI 1.6.8 moves win into session storage and removes the startup query", async () => {
  const f = fixture(), open = { ...chat, kind: "open" as const };
  f.location.href = origin + "/";
  expect(await f.request(open)).toBe(false);
  f.storage.set("codeai_windowScoped", "1");
  expect(await f.request({ kind: "probe" })).toEqual({ open: true, sync: true });
  expect(await f.request(chat)).toBe(true);
  expect(await f.request(open)).toBe(true);
  for (const suffix of ["?pet=1", "?project=x", "?win=1&win=1", "?win=1&project=ssh://remote/", "?connectionId=ssh", "#other", "other"]) {
    f.location.href = origin + "/" + suffix;
    expect(await f.request(open)).toBe(false);
  }
  f.location.href = origin + "/";
  f.storage.set("fufan_projectPath", "ssh://remote/project");
  expect(await f.request(open)).toBe(false);
  f.storage.delete("fufan_projectPath");
  f.storage.set("codeai_remoteConnectionId", "remote");
  for (const suffix of ["", "?win=1"]) {
    f.location.href = origin + "/" + suffix;
    expect(await f.request(open)).toBe(false);
    expect(await f.request(chat)).toBe(false);
  }
  expect(f.openSession).toHaveBeenCalledTimes(1);
});

test("a stale project list falls back to a unique local row and rechecks the window", async () => {
  const f = fixture();
  f.getSessions.mockResolvedValueOnce({ sessions: [] });
  expect(await f.request(chat)).toBe(true);
  expect(f.getSessions.mock.calls).toEqual([[project, expect.any(Number)], [undefined, expect.any(Number)]]);
  expect(f.store.upsertSession).toHaveBeenCalledExactlyOnceWith(f.rows[0]);
  expect(f.openSession).not.toHaveBeenCalled();
  const switched = fixture();
  switched.getSessions.mockResolvedValueOnce({ sessions: [] }).mockImplementationOnce(async () => {
    switched.storage.set("codeai_remoteConnectionId", "remote");
    return { sessions: switched.rows };
  });
  expect(await switched.request(chat)).toBe(false);
  expect(switched.store.sessions).toHaveLength(0);
});

test("only the selected history row is added once, with no window activation", async () => {
  const f = fixture();
  f.rows.push({ ...f.rows[0], id: "other" });
  expect(await f.request({ kind: "probe" })).toEqual({ open: true, sync: true });
  expect(f.load).toHaveBeenCalledWith(f.assets[0].href);
  expect(await f.request(chat)).toBe(true);
  expect(await f.request(chat)).toBe(true);
  expect(f.store.sessions).toEqual([f.rows[0]]);
  expect(f.store.upsertSession).toHaveBeenCalledTimes(1);
  expect(f.openSession).not.toHaveBeenCalled();
  expect(await f.request({ ...chat, kind: "open" })).toBe(true);
  expect(f.openSession).toHaveBeenCalledExactlyOnceWith(project, "", chat.id);
});
test("new builds re-probe current assets and renamed exports without replaying a request", async () => {
  const f = fixture();
  f.assets[0].href = origin + "/assets/index-C_MZRIUX.js";
  expect(await f.request({ kind: "probe" })).toEqual({ open: true, sync: true });
  f.assets[0].href = origin + "/assets/index-next.js";
  f.load.mockRejectedValueOnce(new Error("module changed"));
  expect(await f.request({ kind: "probe" })).toEqual({ open: true, sync: false });
  f.multiWindow.openSession = undefined;
  expect(await f.request({ kind: "probe" })).toEqual({ open: false, sync: true });
  expect(f.load).toHaveBeenLastCalledWith(f.assets[0].href);
  expect(f.getSessions).not.toHaveBeenCalled();
  expect(await f.request(chat)).toBe(true);
  expect(await f.request({ ...chat, kind: "open" })).toBe(false);
  expect(f.openSession).not.toHaveBeenCalled();
  expect(f.current.setProjectPath).not.toHaveBeenCalled();
});

test("open does not import history modules, even when sync is incompatible", async () => {
  const f = fixture();
  Object.assign(f.api, { duplicate: { ...f.api.renamedHistory } });
  expect(await f.request(chat)).toBe(false);
  expect(f.getSessions).not.toHaveBeenCalled();
  f.load.mockClear();
  expect(await f.request({ ...chat, kind: "open" })).toBe(true);
  expect(f.load).not.toHaveBeenCalled();
  expect(f.openSession).toHaveBeenCalledTimes(1);
});

test("a stalled history import cannot block a window link or mutate history later", async () => {
  const f = fixture();
  let finish!: (api: typeof f.api) => void;
  f.load.mockReturnValue(new Promise(resolve => { finish = resolve; }));
  expect(await Promise.all([f.request({ kind: "probe" }), f.request(chat)])).toEqual([{ open: true, sync: false }, false]);
  finish(f.api);
  expect(await f.request({ ...chat, kind: "open" })).toBe(true);
  expect(f.getSessions).not.toHaveBeenCalled();
  expect(f.store.sessions).toEqual([]);
});

test("foreign, unobserved, ambiguous and non-build URLs are never imported", async () => {
  const f = fixture();
  f.assets.push({ href: origin + "/assets/index-other.js" });
  expect(await f.request(chat)).toBe(false);
  f.assets.pop();
  f.performance.getEntriesByName.mockReturnValueOnce([]);
  expect(await f.request(chat)).toBe(false);
  for (const url of ["https://other.invalid/assets/index-X.js", origin + "/assets/index-x.js?x", origin + "/assets/index-../x.js"]) {
    f.assets[0].href = url;
    expect(await f.request(chat)).toBe(false);
  }
  expect(f.load).not.toHaveBeenCalled();
  expect(f.openSession).not.toHaveBeenCalled();
});

test("mismatched project, ambiguous ID, hidden entry and navigation during the lookup do not touch history", async () => {
  const f = fixture();
  expect(await f.request({ ...chat, project: "C:/elsewhere" })).toBe(false);
  f.rows.push({ ...f.rows[0] });
  expect(await f.request(chat)).toBe(false);
  f.rows.pop();
  f.rows[0].messageCount = 0;
  expect(await f.request(chat)).toBe(false);
  f.rows[0].messageCount = 1;
  f.getSessions.mockImplementationOnce(async () => { f.current.projectPath = "C:/moved"; return { sessions: f.rows }; });
  expect(await f.request(chat)).toBe(false);
  f.location.href = origin + "/?win=1&connectionId=remote";
  expect(await f.request({ ...chat, kind: "open" })).toBe(false);
  f.location.href = "http://127.0.0.1:1000/?win=1";
  expect(await f.request({ ...chat, kind: "open" })).toBe(false);
  expect(f.openSession).not.toHaveBeenCalled();
  expect(f.store.sessions).toEqual([]);
});
