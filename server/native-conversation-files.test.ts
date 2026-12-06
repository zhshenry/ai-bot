import { appendFileSync, mkdirSync, mkdtempSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readNativeFiles } from "./native-conversation-files.ts";
import { assertNativeConversation, lockNativeConversation, nativeBindings, nativeConversationSource, setNativeBinding } from "./native-conversations.ts";
import { removeTempDir } from "./testing/cleanup.ts";

let root: string, claude: string, pi: string, project: string;
const signal = () => new AbortController().signal;
const jsonl = (file: string, rows: unknown[]) => writeFileSync(file, `${rows.map(row => JSON.stringify(row)).join("\n")}\n`);
const query = (action: "list" | "read" | "inspect", threadId?: string, cursor?: string, limit?: number) => ({ application: "claude", action, threadId, cursor, limit });
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "aibot-native-history-")); claude = join(root, "claude"); pi = join(root, "pi"); project = join(root, "project");
  mkdirSync(join(claude, "projects", "encoded-project"), { recursive: true }); mkdirSync(join(pi, "sessions", "encoded-project"), { recursive: true }); mkdirSync(project);
});
afterEach(() => removeTempDir(root));
const claudeFile = (id = "chosen-chat") => join(claude, "projects", "encoded-project", `${id}.jsonl`);
const seedClaude = () => jsonl(claudeFile(), [
  { type: "user", sessionId: "chosen-chat", cwd: project, uuid: "u1", message: { content: "original blue orchid" } },
  { type: "assistant", sessionId: "chosen-chat", cwd: project, uuid: "a1", message: { model: "original-model", content: [{ type: "thinking", thinking: "private" }, { type: "text", text: "original reply" }, { type: "tool_use", name: "Bash", input: { command: "secret" } }] } },
  { type: "custom-title", customTitle: "Chosen project" },
]);

describe("native transcript readers", () => {
  it("lists Claude projects and reads bounded text history without running the engine or changing files", () => {
    seedClaude(); const before = readFileSync(claudeFile(), "utf8");
    const listed = readNativeFiles("claudeAgent", claude, query("list"), signal());
    expect(listed.threads).toMatchObject([{ id: "chosen-chat", cwd: project, model: "original-model", title: "Chosen project" }]);
    const page = readNativeFiles("claudeAgent", claude, query("read", "chosen-chat", undefined, 1), signal());
    expect(page.turns).toEqual([{ id: "a1", messages: [{ role: "assistant", text: "original reply" }] }]);
    expect(page.nextCursor).toBe("1");
    expect(readNativeFiles("claudeAgent", claude, query("read", "chosen-chat", "1", 1), signal()).turns?.[0].messages[0].text).toBe("original blue orchid");
    expect(readFileSync(claudeFile(), "utf8")).toBe(before);
  });

  it("does not expose subagent transcripts as standalone user conversations", () => {
    seedClaude(); mkdirSync(join(claude, "projects", "encoded-project", "subagents"));
    writeFileSync(join(claude, "projects", "encoded-project", "subagents", "private.jsonl"), "not a root conversation");
    expect(readNativeFiles("claudeAgent", claude, query("list"), signal()).threads).toHaveLength(1);
  });

  it("rejects mixed session IDs and invalid middle records but tolerates an incomplete final write", () => {
    seedClaude(); appendFileSync(claudeFile(), '{"type":');
    expect(readNativeFiles("claudeAgent", claude, query("inspect", "chosen-chat"), signal()).thread?.model).toBe("original-model");
    appendFileSync(claudeFile(), "\n{}");
    expect(() => readNativeFiles("claudeAgent", claude, query("read", "chosen-chat"), signal())).toThrow("invalid JSON");
    jsonl(claudeFile(), [{ type: "user", cwd: project, sessionId: "different", message: { content: "wrong history" } }]);
    expect(() => readNativeFiles("claudeAgent", claude, query("inspect", "chosen-chat"), signal())).toThrow("one project and session");
  });

  it("refuses paths outside the native source and symlinked history roots", () => {
    const outside = join(root, "outside.jsonl"); jsonl(outside, [{ type: "session", cwd: project }]);
    expect(() => readNativeFiles("piAgent", pi, query("read", outside), signal())).toThrow("outside");
    symlinkSync(root, join(pi, "sessions", "linked"), process.platform === "win32" ? "junction" : "dir");
    expect(() => readNativeFiles("piAgent", pi, query("read", join(pi, "sessions", "linked", "outside.jsonl")), signal())).toThrow("outside");
  });

  it("reads only the active Pi branch and preserves its model instead of an abandoned branch's model", () => {
    const file = join(pi, "sessions", "encoded-project", "chosen.jsonl");
    jsonl(file, [
      { type: "session", id: "native-id", cwd: project },
      { type: "model_change", id: "m1", parentId: null, provider: "original", modelId: "model" },
      { type: "message", id: "u1", parentId: "m1", message: { role: "user", content: "original request" } },
      { type: "model_change", id: "other-model", parentId: "u1", provider: "wrong", modelId: "branch" },
      { type: "message", id: "abandoned", parentId: "other-model", message: { role: "assistant", content: "abandoned answer" } },
      { type: "message", id: "active", parentId: "u1", message: { role: "assistant", content: [{ type: "text", text: "active answer" }] } },
    ]);
    const result = readNativeFiles("piAgent", pi, query("read", file), signal());
    expect(readNativeFiles("piAgent", pi, query("list"), signal()).threads?.[0].model).toBeUndefined();
    expect(result.turns?.map(turn => turn.messages[0].text)).toEqual(["active answer", "original request"]);
    expect(result.thread?.model).toBe("original/model");
  });

  it("reports missing model metadata and invalid cursors instead of guessing a model", () => {
    jsonl(claudeFile(), [{ type: "user", cwd: project, sessionId: "chosen-chat", message: { content: "unanswered" } }]);
    const thread = readNativeFiles("claudeAgent", claude, query("inspect", "chosen-chat"), signal()).thread!;
    expect(() => assertNativeConversation(thread)).toThrow("original session, project and model");
    expect(() => readNativeFiles("claudeAgent", claude, query("list", undefined, "-1"), signal())).toThrow("cursor");
  });

  it("does not read after cancellation", () => {
    const controller = new AbortController(); controller.abort();
    expect(() => readNativeFiles("claudeAgent", claude, query("list"), controller.signal)).toThrow();
  });
});

it("persists bindings by Bot, source and application and rejects concurrent writers", () => {
  seedClaude(); const thread = readNativeFiles("claudeAgent", claude, query("inspect", "chosen-chat"), signal()).thread!;
  const bot = crypto.randomUUID(), source = nativeConversationSource(claude);
  setNativeBinding(bot, "claude", source, thread, true);
  try {
    expect(nativeBindings(bot, "claude", source)).toEqual([thread]);
    expect(nativeBindings(crypto.randomUUID(), "claude", source)).toEqual([]);
    expect(nativeBindings(bot, "claude-desktop", source)).toEqual([]);
    expect(nativeBindings(bot, "claude", nativeConversationSource(pi))).toEqual([]);
    const unlock = lockNativeConversation(source, thread.id);
    expect(() => lockNativeConversation(source, thread.id)).toThrow("already running"); unlock();
    lockNativeConversation(source, thread.id)();
  } finally { setNativeBinding(bot, "claude", source, thread, false); }
  expect(readFileSync(claudeFile(), "utf8")).toContain("original blue orchid");
});
