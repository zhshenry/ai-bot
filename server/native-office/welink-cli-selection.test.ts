import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { afterEach, expect, test, vi } from "vitest";
import { NativeOfficeConnections } from "./connections.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";

const cleanup: Array<() => void> = [];
afterEach(() => { cleanup.splice(0).reverse().forEach(fn => fn()); vi.unstubAllEnvs(); });
function fixture() {
  const directory = mkdtempSync(join(tmpdir(), "aibot-office-cli-"));
  cleanup.push(() => rmSync(directory, { recursive: true, force: true }));
  const selected = join(directory, "portable", "welink-cli.exe");
  mkdirSync(join(directory, "portable")); writeFileSync(selected, "fixture, never run");
  vi.stubEnv("AI_BOT_TEST_OFFICE_ORIGIN", "http://127.0.0.1:1");
  const servers: Record<string, unknown> = {}, add = vi.fn(), remove = vi.fn();
  const make = (supported = true) => {
    const connection = new NativeOfficeConnections({ supported, dataDir: directory, servers: () => servers, config: { add, remove } });
    cleanup.push(() => connection.close()); return connection;
  };
  return { selected, servers, make, add, remove };
}

test("saving a selected office CLI survives restart without connecting, logging in or changing MCP", async () => {
  const f = fixture(), first = f.make();
  expect(await first.selectCli(f.selected)).toMatchObject({ connected: false, cliSelectedPath: f.selected });
  expect(f.make().status("welink").cliSelectedPath).toBe(f.selected);
  await expect(first.selectCli(join(f.selected, "..", "SKILL.md"))).rejects.toThrow();
  expect(first.status("welink").cliSelectedPath).toBe(f.selected);
  await first.selectCli();
  expect(f.make().status("welink").cliSelectedPath).toBeUndefined();
  expect(f.add).not.toHaveBeenCalled(); expect(f.remove).not.toHaveBeenCalled();
});

test("saved account bindings and unsupported hosts refuse tool replacement and installation", async () => {
  const f = fixture(), connection = f.make();
  f.servers.welink = { command: process.execPath, args: [SPAWNED_PROXIES.nativeOffice, "welink", "bound.exe", "fixture"], enabled: true };
  await expect(connection.selectCli(f.selected)).rejects.toThrow(/Disconnect/);
  expect(() => connection.installCli()).toThrow();
  expect(connection.status("welink").executable).toBe("bound.exe");
  await expect(f.make(false).selectCli(f.selected)).rejects.toThrow();
  expect(() => f.make(false).installCli()).toThrow();
  expect(f.add).not.toHaveBeenCalled(); expect(f.remove).not.toHaveBeenCalled();
});
