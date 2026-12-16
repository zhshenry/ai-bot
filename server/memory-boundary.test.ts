import { existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { DATA_DIR } from "./config.ts";
import { delegatedStorageRefusal, toolStorageRefusal } from "./internal-storage-guard.ts";
import { hostFileRelay } from "./host-file-tools.ts";
import { botMemoryUpdate } from "./memory-forget.ts";
import { ensureWorkspace, memorySystemPrompt, readMemoryTopic, workspaceDir } from "./workspace.ts";

const opts = { source: "chat", aboutMe: null };
const relay = hostFileRelay(DATA_DIR, [DATA_DIR], { check: async () => {}, workspace: async () => DATA_DIR });

it("refuses private state even with a writable parent and permits ordinary same-name files", async () => {
  const root = ensureWorkspace("files");
  const save = (path: string) => relay({ name: "write_file", arguments: { path, content: "sample" } })!;
  for (const path of ["memory/topic.md", "memory/log/2026-12-16.md", "../peer/MEMORY.md", "../../routines.json", "../../account-memory.json"]) {
    const target = join(root, path);
    expect((await save(target)).isError, path).toBe(true);
    expect(existsSync(target)).toBe(false);
  }
  const ordinary = join(root, "project", "MEMORY.md");
  expect((await save(ordinary)).isError).toBeUndefined();
  expect(readFileSync(ordinary, "utf8")).toBe("sample");
  const alias = join(root, "alias");
  symlinkSync(join(root, "memory"), alias, "junction");
  expect((await save(join(alias, "topic.md"))).isError).toBe(true);
});

it("writes a named topic through the owner, preserving provenance, metadata and other notes", () => {
  const root = ensureWorkspace("topics");
  const before = readFileSync(join(root, "MEMORY.md"), "utf8");
  const write = (args: Record<string, string>) => botMemoryUpdate("topics", { action: "append", topic: "项目.md", ...args }, opts);
  expect(write({ text: "Owner: Lee" }).ok).toBe(true);
  expect(readMemoryTopic("topics", "项目.md")).toContain("from chat");
  expect(write({ action: "replace", oldText: "Owner: Lee", text: "Owner: Wu" }).ok).toBe(true);
  expect(write({ action: "remove", oldText: "title: 项目" }).ok).toBe(false);
  expect(readMemoryTopic("topics", "项目.md")).toContain("Owner: Wu");
  for (const topic of ["archive.md", "ARCHIVE.md", "log/a.md", "../other.md", "C:\\file.md", "NUL.md", ""]) {
    expect(write({ text: "bad", topic }).ok, topic).toBe(false);
  }
  expect(write({ action: "forget", oldText: "Owner" }).ok).toBe(false);
  expect(readFileSync(join(root, "MEMORY.md"), "utf8")).toBe(before);
});

it("blocks explicit native requests, commands, batch deletion and redirected recovery before approval", async () => {
  const root = ensureWorkspace("preflight"), path = join(root, "memory", "project notes.md");
  for (const [operation, input] of Object.entries({
    trash_files: { files: [{ path: join(root, "ok.txt") }, { path }] },
    restore_file_revision: { path: join(root, "ordinary.md"), destination_path: path },
    write_file: { path, overwrite: true },
  })) expect(await toolStorageRefusal({ kind: "host-file", operation, input })).toContain("memory_update");
  expect(await delegatedStorageRefusal('Edit "' + path + '"')).toContain("memory_update");
  expect(await toolStorageRefusal({ input: { command: "echo x > MEMORY.md" } }, root)).toContain("memory_update");
  expect(await delegatedStorageRefusal("Check memory usage of the process", root)).toBeNull();
  expect(await delegatedStorageRefusal("Edit MEMORY.md", join(root, "project"))).toBeNull();
  expect(await delegatedStorageRefusal("write " + join(DATA_DIR, "routines.json"))).toContain("routine_state_update");
});

it("rejects linked topic directories", () => {
  const dest = ensureWorkspace("other");
  mkdirSync(workspaceDir("linked"), { recursive: true });
  symlinkSync(dest, join(workspaceDir("linked"), "memory"), "junction");
  writeFileSync(join(dest, "note.md"), "unchanged");
  expect(botMemoryUpdate("linked", { action: "append", text: "bad", topic: "note.md" }, opts).ok).toBe(false);
  expect(readFileSync(join(dest, "note.md"), "utf8")).toBe("unchanged");
});

it("rejects operational checkpoints but keeps stable project knowledge", () => {
  const text = "WeLink巡检水位 v1：maxId=12345，时间=20:19，已看会话 17/20";
  for (const topic of [undefined, "巡检.md"]) {
    expect(botMemoryUpdate("poll", { action: "append", text, topic }, opts)).toMatchObject({ ok: false, error: expect.stringContaining("routine_state") });
  }
  expect(botMemoryUpdate("poll", { action: "append", text: "The API uses maxId for pagination." }, opts).ok).toBe(true);
  expect(botMemoryUpdate("poll", { action: "append", text: "用户要求不要用记忆保存巡检水位。" }, opts).ok).toBe(true);
  expect(memorySystemPrompt("poll", { fileTools: true, managedWrites: false })).not.toContain("update it with your file tools");
});
