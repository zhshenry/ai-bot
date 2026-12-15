import { mkdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { MEMORY_READ_PAGE_CHARS, memoryReadResponse, readInternalMemoryPage } from "./memory-read.ts";
import { ensureWorkspace, workspaceDir, writeMemoryTopic } from "./workspace.ts";

it("reads a named Chinese topic beyond the search snippet and retains the raw source", () => {
  const bot = "internal-read-unicode", file = "memory/codex连接器.md";
  const prefix = '- 2026-12-13 · from chat "A long original conversation title" · ';
  const raw = prefix + "Use Codex history for 2099-12-20. · until 2099-12-31\n" + "中".repeat(MEMORY_READ_PAGE_CHARS - 50) + "😀" + "Tail answer without search words.";
  writeMemoryTopic(bot, "codex连接器.md", raw);
  let page = readInternalMemoryPage(bot, file), combined = page.text;
  expect(page.next_offset).not.toBeNull();
  while (page.next_offset !== null) {
    expect(page.text).not.toMatch(/[\uD800-\uDBFF]$/);
    page = readInternalMemoryPage(bot, file, { offset: page.next_offset, revision: page.revision });
    combined += page.text;
  }
  expect(combined).toContain("Tail answer without search words.");
  expect(combined).toContain("[recorded 2026-12-13]");
  expect(combined).toContain("until 2099-12-31");
  expect(combined).not.toContain("from chat");
  expect(readInternalMemoryPage(bot, file, { view: "source" }).text).toContain(prefix);
  expect(readFileSync(join(workspaceDir(bot), file), "utf8")).toBe(raw);
});

it("requires the same revision and view for subsequent pages", () => {
  const bot = "internal-read-revision", file = "memory/revision.md";
  writeMemoryTopic(bot, "revision.md", "x".repeat(7_000));
  const first = readInternalMemoryPage(bot, file);
  expect(() => readInternalMemoryPage(bot, file, { offset: 6_000 })).toThrow("memoryRevision");
  expect(() => readInternalMemoryPage(bot, file, { offset: 6_000, revision: first.revision, view: "source" })).toThrow("view differs");
  writeMemoryTopic(bot, "revision.md", "y".repeat(7_000));
  expect(() => readInternalMemoryPage(bot, file, { offset: 6_000, revision: first.revision })).toThrow("Memory changed");
});

it("keeps a surrogate pair intact at a page boundary", () => {
  writeMemoryTopic("internal-read-boundary", "boundary.md", "x".repeat(MEMORY_READ_PAGE_CHARS - 1) + "😀tail");
  const first = readInternalMemoryPage("internal-read-boundary", "memory/boundary.md");
  expect(first.next_offset).toBe(MEMORY_READ_PAGE_CHARS - 1);
  const last = readInternalMemoryPage("internal-read-boundary", "memory/boundary.md", { offset: first.next_offset!, revision: first.revision });
  expect(last.text).toBe("😀tail");
});

it.each(["../other/MEMORY.md", "memory/../MEMORY.md", "memory/threads/id.md", "memory\\topic.md", "/etc/passwd", "C:\\secrets.md"])("rejects a non-memory reference %s", (file) => {
  expect(() => readInternalMemoryPage("internal-read-path", file)).toThrow();
});

it("keeps private owner selection in the server and leaves absent documents absent", () => {
  writeMemoryTopic("internal-read-peer", "private.md", "Peer-only secret");
  const page = readInternalMemoryPage("internal-read-owner", "memory/private.md");
  expect(page.exists).toBe(false);
  expect(page.text).toBe("");
  const query = new URLSearchParams({ scope: "memory", memoryFile: "memory/private.md", forBotId: "internal-read-peer" });
  expect(memoryReadResponse("internal-read-owner", query, true).status).toBe(400);
});

it("rejects disabled memory, mixed modes, invalid offsets and duplicate arguments", () => {
  const base = { scope: "memory", memoryFile: "MEMORY.md" };
  expect(memoryReadResponse("internal-read-request", new URLSearchParams(base), false).status).toBe(403);
  const extras: Record<string, string>[] = [{ scope: "account" }, { q: "a" }, { threadId: "peer" }, { memoryOffset: "1.5" }, { memoryView: "invalid" }];
  for (const extra of extras) {
    expect(memoryReadResponse("internal-read-request", new URLSearchParams({ ...base, ...extra }), true).status).toBe(400);
  }
  const duplicate = new URLSearchParams(base); duplicate.append("memoryFile", "memory/other.md");
  expect(memoryReadResponse("internal-read-request", duplicate, true).status).toBe(400);
});

it("refuses linked memory directories and workspace roots", () => {
  const outside = ensureWorkspace("internal-read-link-peer");
  writeFileSync(join(outside, "MEMORY.md"), "Peer-only secret");
  const owner = workspaceDir("internal-read-link-owner");
  mkdirSync(owner, { recursive: true });
  symlinkSync(outside, join(owner, "memory"), process.platform === "win32" ? "junction" : "dir");
  expect(() => readInternalMemoryPage("internal-read-link-owner", "memory/private.md")).toThrow("escapes");
  const linked = workspaceDir("internal-read-linked-root");
  mkdirSync(join(linked, ".."), { recursive: true });
  symlinkSync(outside, linked, process.platform === "win32" ? "junction" : "dir");
  expect(() => readInternalMemoryPage("internal-read-linked-root", "MEMORY.md")).toThrow("workspace cannot be a link");
});
