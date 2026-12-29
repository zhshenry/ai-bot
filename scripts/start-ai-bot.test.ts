import { EventEmitter } from "node:events";
import { homedir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { publicConnectorSource } from "../server/connector-packages/source.ts";

const launch = vi.hoisted(() => ({ spawn: vi.fn(), prepare: vi.fn() }));
vi.mock("./prepare-browser.mjs", () => ({ prepareDevBrowser: launch.prepare }));
vi.mock("node:child_process", () => ({ spawn: launch.spawn }));
vi.mock("node:fs", async (original) => ({ ...await original<typeof import("node:fs")>(), existsSync: () => true }));
vi.mock("node:module", () => ({ createRequire: () => () => "fixture-electron" }));
vi.mock("node:net", () => ({ createServer: () => ({
  once() { return this; },
  listen(_port: number, _host: string, ready: () => void) { ready(); },
  close(done: () => void) { done(); },
}) }));

const argv = process.argv;
const signalListeners = new Map<string, Set<(...args: any[]) => void>>();

beforeEach(() => {
  vi.resetModules();
  launch.spawn.mockReset();
  launch.prepare.mockReset().mockResolvedValue({ AI_BOT_RESOURCES_PATH: "dev-resources", AI_BOT_BROWSER_MANIFEST_SHA256: "fixture-pin" });
  for (const name of ["AI_BOT_RESOURCES_PATH", "AI_BOT_BROWSER_MANIFEST_SHA256", "AI_BOT_AGENT_BROWSER_PATH", "AI_BOT_CHROME_PATH", "AGENT_BROWSER_EXECUTABLE_PATH", "AI_BOT_DEV_BROWSER_ERROR"]) vi.stubEnv(name, undefined);
  vi.stubEnv("AI_BOT_PUBLIC_CONNECTOR_SOURCE", undefined);
  for (const name of ["AI_BOT_DATA_DIR", "AI_BOT_DATA_DIR", "ONOBOT_DATA_DIR"]) vi.stubEnv(name, "");
  launch.spawn.mockImplementation((_command: string, args: string[]) => {
    const child = Object.assign(new EventEmitter(), { exitCode: null, signalCode: null, kill: vi.fn() });
    if (args.some((arg) => arg.endsWith("prepare-cua-win.mjs"))) queueMicrotask(() => child.emit("exit", 0));
    return child;
  });
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true })));
  for (const signal of ["SIGINT", "SIGTERM"]) signalListeners.set(signal, new Set(process.listeners(signal)));
});

afterEach(() => {
  process.argv = argv;
  for (const [signal, before] of signalListeners) for (const listener of process.listeners(signal)) {
    if (!before.has(listener)) process.removeListener(signal, listener);
  }
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("AI Bot startup ownership", () => {
  it.each([
    { args: [], web: false, dev: false },
    { args: ["--dev"], web: false, dev: true },
    { args: ["--web"], web: true, dev: false },
    { args: ["--dev", "--web"], web: true, dev: true },
  ])("starts the correct server owner for $args", async ({ args, web, dev }) => {
    process.argv = [argv[0]!, "scripts/start-ai-bot.mjs", ...args];
    await import("./start-ai-bot.mjs");
    const calls = launch.spawn.mock.calls as Array<[string, string[], { env: NodeJS.ProcessEnv }]>;
    const server = calls.filter(([, args]) => args.includes("server/dev-server.ts"));
    const desktop = calls.filter(([command]) => command === "fixture-electron");
    const ui = calls.filter(([, args]) => args.some((arg) => arg.replaceAll("\\", "/").endsWith("vite/bin/vite.js")));
    expect(server).toHaveLength(web ? 1 : 0);
    expect(desktop).toHaveLength(web ? 0 : 1);
    expect(ui).toHaveLength(dev ? 1 : 0);
    const owner = (web ? server : desktop)[0]![2].env;
    const defaultSource = dev && !web && process.platform === "win32" && process.arch === "x64";
    expect(launch.prepare).toHaveBeenCalledTimes(defaultSource ? 1 : 0);
    expect(owner.AI_BOT_RESOURCES_PATH).toBe(defaultSource ? "dev-resources" : undefined);
    expect(owner.AI_BOT_BROWSER_MANIFEST_SHA256).toBe(defaultSource ? "fixture-pin" : undefined);
    expect(owner.AI_BOT_PUBLIC_CONNECTOR_SOURCE).toBe(defaultSource ? JSON.stringify(publicConnectorSource) : undefined);
    if (dev) expect(owner.AI_BOT_STATIC_DIR).toBeUndefined();
    for (const [, , options] of calls) {
      expect(options.env.AI_BOT_DATA_DIR).toBe(join(homedir(), ".aibot"));
      if (web) expect(options.env.AI_BOT_DESKTOP_SERVER).not.toBe("1");
      else expect(options.env.AI_BOT_DESKTOP_SERVER).toBe("1");
    }
    if (!web) expect(fetch).not.toHaveBeenCalledWith(expect.stringContaining("/api/health"), expect.anything());
  });

  it.each(["AI_BOT_RESOURCES_PATH", "AI_BOT_AGENT_BROWSER_PATH", "AI_BOT_CHROME_PATH", "AGENT_BROWSER_EXECUTABLE_PATH"])("preserves an explicit %s", async (name) => {
    vi.stubEnv(name, "custom");
    process.argv = [argv[0]!, "scripts/start-ai-bot.mjs", "--dev"];
    await import("./start-ai-bot.mjs");
    expect(launch.prepare).not.toHaveBeenCalled();
    expect(launch.spawn.mock.calls.find(([command]) => command === "fixture-electron")![2].env[name]).toBe("custom");
  });

  it.runIf(process.platform === "win32" && process.arch === "x64")("reports browser preparation failure without blocking development", async () => {
    launch.prepare.mockRejectedValue(new Error("github.com ENOTFOUND"));
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      process.argv = [argv[0]!, "scripts/start-ai-bot.mjs", "--dev"];
      await import("./start-ai-bot.mjs");
      const env = launch.spawn.mock.calls.find(([command]) => command === "fixture-electron")![2].env;
      expect(env.AI_BOT_DEV_BROWSER_ERROR).toContain("github.com ENOTFOUND");
      expect(log).toHaveBeenCalledWith(env.AI_BOT_DEV_BROWSER_ERROR);
    } finally { log.mockRestore(); }
  });

  it.each(["fixture", ""])("preserves the desktop developer's explicit connector source %j", async (source) => {
    vi.stubEnv("AI_BOT_PUBLIC_CONNECTOR_SOURCE", source);
    process.argv = [argv[0]!, "scripts/start-ai-bot.mjs", "--dev"];
    await import("./start-ai-bot.mjs");
    const desktop = launch.spawn.mock.calls.find(([command]) => command === "fixture-electron");
    expect(desktop![2].env.AI_BOT_PUBLIC_CONNECTOR_SOURCE).toBe(source);
  });

  it.each(["AI_BOT_DATA_DIR", "AI_BOT_DATA_DIR", "ONOBOT_DATA_DIR"])("honors an explicit %s for isolated or custom workspaces", async (name) => {
    const data = join(homedir(), "custom-fixture"); vi.stubEnv(name, data);
    process.argv = [argv[0]!, "scripts/start-ai-bot.mjs", "--web"];
    await import("./start-ai-bot.mjs");
    for (const [, , options] of launch.spawn.mock.calls) expect(options.env.AI_BOT_DATA_DIR).toBe(data);
  });
});
