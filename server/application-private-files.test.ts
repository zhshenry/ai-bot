import { linkSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";
import { hostFileRelay } from "./host-file-tools.ts";
import { stripComputerCredentialEnv } from "./credential-env.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { recursive: true, force: true }); });
function fixture() {
  const root = mkdtempSync(join(tmpdir(), "ai-bot-private-files-")); dirs.push(root);
  const home = join(root, "home"), data = join(root, "custom-data");
  mkdirSync(home); mkdirSync(data); mkdirSync(join(data, "people-connections")); mkdirSync(join(data, "workspaces"));
  writeFileSync(join(data, "logins-key"), "fixture-private-master-key"); writeFileSync(join(data, "config.json"), "fixture-config-with-key");
  writeFileSync(join(data, "workspaces", "notes.txt"), "fixture-bot-document");
  const relay = hostFileRelay(home, [data], { check: async () => {}, workspace: async () => join(data, "workspaces") });
  const call = async (name: string, path: string, extra: Record<string, unknown> = {}) => relay({ name, arguments: { path, ...extra } })!;
  return { root, home, data, call };
}

it("protects application keys, configuration and member connection directories while keeping workspace files usable", async () => {
  const { data, call } = fixture();
  for (const name of ["logins-key", "config.json", "people-connections"]) {
    const result = await call(name === "people-connections" ? "list_files" : "read_file", join(data, name));
    expect(result.isError).toBe(true); expect(JSON.stringify(result)).not.toContain("fixture-private-master-key");
  }
  expect((await call("read_file", join(data, "workspaces", "notes.txt"))).content[0].text).toContain("fixture-bot-document");
  const listed = JSON.stringify(await call("list_files", data));
  expect(listed).toContain("workspaces"); expect(listed).not.toContain("logins-key"); expect(listed).not.toContain("people-connections");
  expect((await call("write_file", join(data, "config.json"), { content: "overwrite", overwrite: true })).isError).toBe(true);
  expect(readFileSync(join(data, "config.json"), "utf8")).toBe("fixture-config-with-key");
});

it("refuses junctions and hard links to the private key", async () => {
  const { home, data, call } = fixture();
  symlinkSync(data, join(home, "innocent-folder"), process.platform === "win32" ? "junction" : "dir");
  linkSync(join(data, "logins-key"), join(home, "innocent-file.txt"));
  expect((await call("read_file", join(home, "innocent-folder", "logins-key"))).isError).toBe(true);
  expect((await call("write_file", join(home, "innocent-folder", "config.json"), { content: "overwrite", overwrite: true })).isError).toBe(true);
  expect((await call("read_file", join(home, "innocent-file.txt"))).isError).toBe(true);
});

it("protects CLI session files and the desktop credential document", async () => {
  const { home, call } = fixture();
  const sessions = join(home, ".config", "aibot", "sessions"), desktop = join(home, "AppData", "Roaming", "AI Bot");
  mkdirSync(sessions, { recursive: true }); mkdirSync(desktop, { recursive: true });
  writeFileSync(join(sessions, "local"), "fixture-cli-token"); writeFileSync(join(desktop, "credentials.bin"), "fixture-sealed-desktop");
  expect((await call("read_file", join(sessions, "local"))).isError).toBe(true);
  expect((await call("read_file", join(desktop, "credentials.bin"))).isError).toBe(true);
});

it("removes workspace and model keys from computer-helper environments, including Windows casing variants", () => {
  const env = { Path: "fixture-path", OPENAI_API_KEY: "fixture-model", anthropic_api_key: "fixture-cli", OnObOt_VaUlT_KeY: "fixture-master", AI_BOT_TTS_KEY: "fixture-voice", AI_BOT_CLOUD_BOAT_TOKEN: "fixture-control", PUBLIC: "fixture-value" };
  stripComputerCredentialEnv(env);
  expect(env).toEqual({ Path: "fixture-path", PUBLIC: "fixture-value" });
});

it.each([".aibot", ".ai-bot", ".onobot"])("protects private configuration in %s without an explicit custom data directory", async (name) => {
  const { home, call } = fixture();
  const directory = join(home, name); mkdirSync(directory);
  const config = join(directory, "config.json"); writeFileSync(config, "fixture-private-config");
  const read = await call("read_file", config);
  expect(read.isError).toBe(true); expect(JSON.stringify(read)).toContain("private credential storage");
  expect((await call("write_file", config, { content: "overwrite", overwrite: true })).isError).toBe(true);
  expect(readFileSync(config, "utf8")).toBe("fixture-private-config");
});
