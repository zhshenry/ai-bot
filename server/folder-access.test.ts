import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { FolderAccessStore } from "./folder-access.ts";
import { hostFileRelay } from "./host-file-tools.ts";
import { hostFileAccessClient } from "./host-file-access-client.ts";
import { excludedWorkspaceAuthPath } from "./workspace-backup-policy.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function fixture() {
  const temporary = mkdtempSync(join(tmpdir(), "ai-bot-folder-access-")); dirs.push(temporary);
  const script = `Add-Type 'using System.Text; using System.Runtime.InteropServices; public static class ShortPath { [DllImport("kernel32.dll", CharSet=CharSet.Unicode)] public static extern uint GetShortPathName(string path, StringBuilder result, uint size); }'; $buffer = New-Object System.Text.StringBuilder 4096; if ([ShortPath]::GetShortPathName('${temporary.replaceAll("'", "''")}',$buffer,4096) -eq 0) { throw 'Short path unavailable' }; $buffer.ToString()`;
  const root = process.platform === "win32" ? execFileSync(join(process.env.SystemRoot!, "System32", "WindowsPowerShell", "v1.0", "powershell.exe"),
    ["-NoProfile", "-NonInteractive", "-EncodedCommand", Buffer.from(script, "utf16le").toString("base64")], { encoding: "utf8" }).trim() : temporary;
  const data = join(root, "data"), home = join(root, "home"), external = join(root, "reports"), workspace = join(data, "workspaces", "alice");
  for (const dir of [workspace, home, external]) mkdirSync(dir, { recursive: true });
  writeFileSync(join(workspace, "own.txt"), "own document"); writeFileSync(join(external, "report.txt"), "private report");
  const permissions = new FolderAccessStore(data, home);
  const relay = hostFileRelay(home, [data], { workspace: async () => workspace, check: (path, write) => permissions.assert("alice", path, write) });
  return { root, data, home, external, workspace, permissions, call: (name: string, path?: string, extra = {}) => relay({ name, arguments: { ...(path ? { path } : {}), ...extra } })! };
}
it("defaults to the bot's workspace, refuses other folders and grants read access to that bot only", async () => {
  const test = fixture();
  expect(JSON.stringify(await test.call("list_files"))).toContain("own.txt");
  expect((await test.call("read_file", join(test.external, "report.txt"))).isError).toBe(true);
  const grant = await test.permissions.grant("alice", test.external, "read");
  expect(JSON.stringify(await test.call("read_file", join(test.external, "report.txt")))).toContain("private report");
  await expect(test.permissions.assert("bob", join(test.external, "report.txt"), false)).rejects.toThrow("outside");
  expect((await test.call("write_file", join(test.external, "new", "file.txt"), { content: "write" })).isError).toBe(true);
  expect(existsSync(join(test.external, "new"))).toBe(false);
  expect(new FolderAccessStore(test.data, test.home).list("alice")).toEqual([grant]);
  test.permissions.revoke("alice", grant.id);
  expect((await test.call("read_file", join(test.external, "report.txt"))).isError).toBe(true);
});
it("allows writes only after a write grant and never permits application credentials or the grant store", async () => {
  const test = fixture();
  await test.permissions.grant("alice", test.external, "write");
  expect((await test.call("write_file", join(test.external, "new.txt"), { content: "allowed" })).isError).toBeUndefined();
  await test.permissions.grant("alice", test.root, "write");
  for (const name of ["logins-key", "folder-access.json", "config.json"]) {
    if (name !== "folder-access.json") writeFileSync(join(test.data, name), "private");
    expect((await test.call("read_file", join(test.data, name))).isError).toBe(true);
    expect((await test.call("write_file", join(test.data, name), { content: "replace", overwrite: true })).isError).toBe(true);
  }
  expect(excludedWorkspaceAuthPath("folder-access.json")).toBe(true);
});
it("refuses a junction out of the workspace and a previously approved folder replaced at the same path", async () => {
  const test = fixture();
  symlinkSync(test.external, join(test.workspace, "jump"), process.platform === "win32" ? "junction" : "dir");
  expect((await test.call("read_file", join(test.workspace, "jump", "report.txt"))).isError).toBe(true);
  await test.permissions.grant("alice", test.external, "read");
  expect((await test.call("read_file", join(test.workspace, "jump", "report.txt"))).isError).toBeUndefined();
  renameSync(test.external, `${test.external}-old`); mkdirSync(test.external); writeFileSync(join(test.external, "report.txt"), "replacement");
  expect((await test.call("read_file", join(test.external, "report.txt"))).isError).toBe(true);
});
it("does not follow a redirected workspace parent into an unapproved folder", async () => {
  const test = fixture(), parent = join(test.data, "workspaces"), redirected = join(test.external, "alice");
  renameSync(parent, `${parent}-old`); mkdirSync(redirected); writeFileSync(join(redirected, "private.txt"), "private");
  symlinkSync(test.external, parent, process.platform === "win32" ? "junction" : "dir");
  expect((await test.call("read_file", join(test.workspace, "private.txt"))).isError).toBe(true);
});
it("fails closed for unreadable grants and an unavailable authorization service", async () => {
  const test = fixture();
  writeFileSync(join(test.data, "folder-access.json"), "damaged");
  await expect(test.permissions.assert("alice", join(test.external, "report.txt"), false)).rejects.toThrow("could not be read");
  await expect(test.permissions.grant("alice", test.external, "read")).rejects.toThrow("could not be read");
  const client = hostFileAccessClient("http://127.0.0.1:8799/api/internal/computer-control", "fixture-token", async () => new Response("{}", { status: 200 }));
  await expect(client.check(join(test.external, "report.txt"), false)).rejects.toThrow("could not be confirmed");
});
