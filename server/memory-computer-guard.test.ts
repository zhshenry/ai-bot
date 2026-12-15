import { expect, it } from "vitest";
import { internalMemoryComputerRefusal } from "./memory-computer-guard.ts";
import { localComputerCallQuery } from "./local-computer-guidance.ts";

it.each([
  ["C:\\Users\\fixture\\.aibot\\workspaces\\owner", "C:/Users/fixture/.aibot/workspaces/owner/memory/codex连接器.md"],
  ["C:\\Users\\fixture\\.aibot\\workspaces\\owner", "c:\\users\\fixture\\.aibot\\workspaces\\owner\\MEMORY.MD"],
  ["/fixture/workspaces/owner", "/fixture/workspaces/owner/memory/topic.md"],
  ["/fixture/workspaces/owner", "/fixture/workspaces/owner/memory"],
  ["/fixture/workspaces/owner", "/fixture/workspaces/owner/MEMORY.md"],
])("redirects a known internal path before computer permission: %s", (root, target) => {
  const query = localComputerCallQuery({ params: { name: "read_file", arguments: { path: target } } });
  expect(query.memoryPath).toBe(target);
  expect(internalMemoryComputerRefusal(query.memoryPath, [root])).toContain("session_search scope=memory");
});

it.each([
  "/fixture/workspaces/owner2/memory/topic.md", "/fixture/workspaces/owner/project.md",
  "/fixture/workspaces/owner/memory/../../report.md", "/fixture/Documents/report.md", "memory/topic.md", "",
])("leaves ordinary file authorization intact for %s", (target) => {
  expect(internalMemoryComputerRefusal(target, ["/fixture/workspaces/owner"])).toBeNull();
});

it("does not change screen or write calls", () => {
  expect(localComputerCallQuery({ params: { name: "screenshot", arguments: {} } })).toEqual({});
  expect(localComputerCallQuery({ params: { name: "write_file", arguments: { path: "/fixture/workspaces/owner/MEMORY.md" } } })).toEqual({ files: "1" });
});
