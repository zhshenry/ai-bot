import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { expect, it, onTestFinished } from "vitest";
import { sources } from "../scripts/release/connector-apps.ts";
import { readSource } from "../scripts/release/connector-publish.ts";
import type { PublicConnectorId } from "../shared/connector-packages.ts";
import { switchConnector } from "./connector-packages/runtime.ts";
import { readAcpConversations } from "./drivers/acp/conversations.ts";
import { readDshConversations } from "./dsh-conversations.ts";
import { readHermesHistory } from "./hermes-conversations.ts";
import { readNativeFiles } from "./native-conversation-files.ts";
import { removeTempDir } from "./testing/cleanup.ts";
import { dshHistoryFixture } from "./testing/dsh-history-fixture.ts";

const { folders } = sources();
function activate(id: PublicConnectorId) {
  const { files } = readSource(folders.get(id)!, id);
  switchConnector(id, { instance: id, config: files["connector.json"], tools: files["manifest.json"].tools, adapter: files["adapter.js"] });
  onTestFinished(() => switchConnector(id, undefined));
}

function fixture() {
  const home = mkdtempSync(join(tmpdir(), "native-title-"));
  onTestFinished(() => removeTempDir(home));
  return home;
}

it.each([
  ["claude", "claudeAgent", "custom-title"],
  ["claude-desktop", "claudeAgent", "custom-title"],
  ["pi", "piAgent", "session_info"],
  ["qoder-cn", "qoderCnAgent", "ai-title"],
  ["workbuddy-code", "workbuddyCodeAgent", "ai-title"],
  ["qoder-cn", "qoderCnAgent", "summary"],
  ["workbuddy-code", "workbuddyCodeAgent", "summary"],
] as const)("maps %s transcript title metadata only, preserving the original session", (application, kind, type) => {
  const home = fixture(), dir = join(home, kind === "piAgent" ? "sessions" : "projects");
  mkdirSync(dir);
  const file = join(dir, "chat.jsonl"), id = kind === "piAgent" ? file : "chat";
  const rows = [
    { type: "session", cwd: home },
    { type, id: "title", summary: "", sessionTitle: "Mapped" },
    { type: "message", id: "message", parentId: "title", sessionTitle: "Wrong", message: { role: "user", content: "Fallback" } },
  ];
  writeFileSync(file, rows.map(row => JSON.stringify(row)).join("\n") + "\n");
  const read = (source: string, action: "list" | "read" | "inspect") => readNativeFiles(kind, home, { application: source, action, threadId: id }, AbortSignal.timeout(5000));
  expect(read(application, "list").threads?.[0].title).toBe("Fallback");
  activate(application);
  const expected = { id, cwd: home, title: "Mapped", status: "notLoaded", ephemeral: false };
  expect(read(application, "list").threads).toMatchObject([expected]);
  expect(read(application, "read").thread).toMatchObject(expected);
  expect(read(application, "inspect").thread).toMatchObject({ ...expected, title: "Fallback" });
  if (application === "claude") expect(read("claude-desktop", "read").thread?.title).toBe("Fallback");
});

it.each(["claude", "claude-desktop", "pi"] as const)("a display alias cannot confirm a stale %s rename", application => {
  const home = fixture(), pi = application === "pi", dir = join(home, pi ? "sessions" : "projects");
  mkdirSync(dir);
  const file = join(dir, "chat.jsonl"), threadId = pi ? file : "chat";
  const rows = [
    { type: "session", cwd: home },
    { type: pi ? "session_info" : "custom-title", id: "title", [pi ? "name" : "customTitle"]: "Original", sessionTitle: "Requested" },
  ];
  writeFileSync(file, rows.map(row => JSON.stringify(row)).join("\n") + "\n");
  switchConnector(application, { instance: application, config: { service: application, source: application.endsWith("-desktop") ? "desktop" : "cli" },
    tools: ["session"], adapter: 'Object.assign(() => ({ title: ["sessionTitle"] }), { operations: ["sessionMapping"] })' });
  onTestFinished(() => switchConnector(application, undefined));
  const read = (action: "read" | "inspect") => readNativeFiles(pi ? "piAgent" : "claudeAgent", home, { application, action, threadId }, AbortSignal.timeout(5000));
  expect(read("read").thread?.title).toBe("Requested");
  expect(read("inspect").thread?.title).toBe("Original");
});

it.each(["grok", "cursor", "cursor-desktop", "trae-cn", "qoder-cn", "workbuddy-code", "hermes", "deepseek", "deepseek-desktop"] as const)(
  "maps %s ACP session metadata without changing the engine's state", async application => {
    const cwd = fixture(), file = join(cwd, "state.json");
    writeFileSync(file, JSON.stringify({ id: "first", cwd, model: "original", extraSessions: [
      { sessionId: "second", cwd, sessionTitle: "Mapped", modelId: "original", status: "idle" },
    ] }));
    const connection = { command: process.execPath, args: [resolve("server/testing/fake-native-conversations.ts")], cwd,
      env: { ...process.env, FAKE_NATIVE_KIND: "grok", FAKE_NATIVE_STORE: file }, auth: () => null };
    const read = (action: "list" | "inspect") => readAcpConversations(connection, { application, action, threadId: "second" }, AbortSignal.timeout(5000));
    activate(application === "cursor" ? "grok" : application);
    const expected = { title: "Mapped", id: "second", cwd, model: "original", status: "idle" };
    expect((await read("list")).threads).toMatchObject([{ title: "Original project" }, expected]);
    expect((await read("inspect")).thread).toMatchObject(expected);
  });

it("maps Hermes profile session titles and keeps hidden rows excluded", () => {
  const home = fixture(), file = join(home, "state.db"), db = new DatabaseSync(file);
  db.exec("CREATE TABLE sessions (id TEXT, cwd TEXT, sessionTitle TEXT, hidden INTEGER, started_at INTEGER)");
  db.prepare("INSERT INTO sessions VALUES ('chat', ?, 'Mapped', 0, 1), ('hidden', ?, 'Private', 1, 2)").run(home, home);
  db.close();
  const before = readFileSync(file);
  activate("hermes");
  const expected = { title: "Mapped", id: "chat", cwd: home, status: "notLoaded" };
  const read = (action: "list" | "inspect") => readHermesHistory(home, { application: "hermes", action, threadId: "chat" }, AbortSignal.timeout(5000));
  expect(read("list")?.threads).toMatchObject([expected]);
  expect(read("inspect")?.thread).toMatchObject(expected);
  expect(readFileSync(file)).toEqual(before);
});

it.each(["deepseek", "deepseek-desktop"] as const)("passes only the active %s title fields to the DSH worker", async application => {
  const f = dshHistoryFixture();
  onTestFinished(() => removeTempDir(f.home));
  f.state.threads[0].events[1].data = { sessionTitle: "Mapped" };
  f.state.threads[0].events[2].data.sessionTitle = "Wrong";
  f.save();
  const read = (source: string, action: "list" | "inspect") => readDshConversations(f.cli, f.environment, f.home,
    { application: source, action, threadId: "dsh-original" }, AbortSignal.timeout(15000));
  activate(application);
  const expected = { title: "Mapped", id: "dsh-original", model: "original-provider/original-model", status: "notLoaded" };
  expect((await read(application, "list"))?.threads).toMatchObject([expected]);
  expect((await read(application, "inspect"))?.thread).toMatchObject(expected);
  expect((await read(application === "deepseek" ? "deepseek-desktop" : "deepseek", "inspect"))?.thread?.title).toBe("Read this original prompt");
});
