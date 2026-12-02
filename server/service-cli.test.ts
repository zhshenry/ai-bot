import { existsSync, mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { runServiceCommand } from "./service-cli.ts";
import { removeTempDir } from "./testing/cleanup.ts";

const directories: string[] = [];
afterEach(async () => { for (const directory of directories.splice(0)) await removeTempDir(directory); });

describe("service commands after Linux retirement", () => {
  it.each([false, true])("refuses Linux service creation (sentinel=%s) before writing files", sentinel => {
    const directory = mkdtempSync(join(tmpdir(), "aibot-service-retired-"));
    directories.push(directory);
    const dataDir = join(directory, "untouched"), messages: string[] = [];
    expect(runServiceCommand({ action: "install", dataDir, port: 8799, node: "/usr/bin/node", script: "/app/server.js", platform: "linux", sentinel }, { log: () => {}, error: line => messages.push(line) })).toBe(1);
    expect(messages.join("\n")).toContain("Linux host support has been retired");
    expect(existsSync(dataDir)).toBe(false);
  });

  it("preserves Windows Task Scheduler instructions", () => {
    const messages: string[] = [], io = { log: () => {}, error: (line: string) => messages.push(line) };
    const input = { action: "install" as const, dataDir: "C:\\AI Bot\\data", port: 8799, node: "C:\\Node\\node.exe", script: "C:\\AI Bot\\server.js", platform: "win32" as const };
    expect(runServiceCommand(input, io)).toBe(1);
    expect(messages.join("\n")).toContain("Task Scheduler");
    messages.length = 0;
    expect(runServiceCommand({ ...input, sentinel: true }, io)).toBe(1);
    expect(messages.join("\n")).toContain('schtasks /Create /SC MINUTE /MO 2 /TN "AI Bot Sentinel"');
    expect(messages.join("\n")).toContain("server.js");
    messages.length = 0;
    runServiceCommand({ ...input, sentinel: true, action: "uninstall" }, io);
    expect(messages.join("\n")).toContain('schtasks /Delete /TN "AI Bot Sentinel"');
  });
});
