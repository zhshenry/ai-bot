import { existsSync, mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runServiceCommand, serviceServeArgs } from "./service-cli.ts";
import { removeTempDir } from "./testing/cleanup.ts";

describe("AI Bot service", () => {
  let dir: string;
  const out: string[] = [], err: string[] = [];
  const io = { log: (line: string) => out.push(line), error: (line: string) => err.push(line) };
  beforeEach(() => { dir = mkdtempSync(join(tmpdir(), "aibot-service-")); out.length = 0; err.length = 0; });
  afterEach(() => removeTempDir(dir));
  const base = () => ({ action: "install" as const, dataDir: join(dir, "data"), port: 8799, script: "/opt/ai-bot/server/ai-bot.js", node: "/usr/bin/node", platform: "linux" as const, home: "/home/operator", user: "operator" });

  it("preserves explicit serve options and selects domain before tunnel and public URL", () => {
    expect(serviceServeArgs({ port: 8799, dataDir: "/d", domain: "bot.example.com", tunnel: true, label: "x" })).toEqual(["--port", "8799", "--data-dir", "/d", "--domain", "bot.example.com", "--label", "x"]);
    expect(serviceServeArgs({ port: 1, dataDir: "/d", tunnel: true })).toEqual(["--port", "1", "--data-dir", "/d", "--tunnel"]);
    expect(serviceServeArgs({ port: 1, dataDir: "/d", publicUrl: "https://bot.example.com", lan: true })).toEqual(["--port", "1", "--data-dir", "/d", "--public-url", "https://bot.example.com", "--lan"]);
  });

  it("writes a local Linux service without installing another package", () => {
    expect(runServiceCommand({ ...base(), domain: "bot.example.com" }, io)).toBe(0);
    const unit = readFileSync(join(dir, "data", "ai-bot.service"), "utf8");
    expect(unit).toContain("/opt/ai-bot/server/ai-bot.js serve");
    expect(unit).toContain("--domain bot.example.com");
    expect(unit).toContain("AmbientCapabilities=CAP_NET_BIND_SERVICE");
    expect(out.join("\n")).toContain("sudo systemctl enable --now ai-bot");
    expect(out.join("\n")).toContain("no setcap is needed");
    expect(unit).not.toContain("npm install");
  });

  it("refuses an ephemeral npx path before creating service files", () => {
    expect(runServiceCommand({ ...base(), script: "/home/operator/.npm/_npx/deadbeef/node_modules/ai-bot/ai-bot.js" }, io)).toBe(1);
    expect(err.join("\n")).toContain("permanent local directory");
    expect(existsSync(join(dir, "data"))).toBe(false);
  });

  it("writes a separate Sentinel user timer and prints installation and removal commands", () => {
    const sentinelOut = join(dir, "sentinel-state");
    const input = { ...base(), sentinel: true, sentinelOut, exists: () => false };
    expect(runServiceCommand(input, io)).toBe(0);
    expect(readFileSync(join(sentinelOut, "ai-bot-sentinel.service"), "utf8")).toContain("sentinel --once --data-dir");
    expect(readFileSync(join(sentinelOut, "ai-bot-sentinel.timer"), "utf8")).toContain("OnUnitActiveSec=120s");
    expect(out.join("\n")).toContain("systemctl --user enable --now ai-bot-sentinel.timer");
    expect(out.join("\n")).toContain("issues: " + join(sentinelOut, "issues.jsonl"));
    expect(existsSync(input.dataDir)).toBe(false);
    out.length = 0;
    expect(runServiceCommand({ ...input, action: "uninstall" }, io)).toBe(0);
    expect(out.join("\n")).toContain("systemctl --user disable --now ai-bot-sentinel.timer");
  });

  it("prints Windows Task Scheduler guidance without writing a Linux service", () => {
    const input = { ...base(), platform: "win32" as const, sentinel: true, sentinelOut: "C:\\BotHealth" };
    expect(runServiceCommand(input, io)).toBe(1);
    expect(err.join("\n")).toContain('schtasks /Create /SC MINUTE /MO 2 /TN "AI Bot Sentinel"');
    expect(err.join("\n")).toContain("C:\\BotHealth");
    expect(existsSync(input.dataDir)).toBe(false);
  });

  it.skipIf(process.platform === "win32")("rejects a Sentinel output inside private data and unit-file injection", () => {
    const input = { ...base(), sentinel: true, exists: () => false };
    mkdirSync(input.dataDir);
    expect(runServiceCommand({ ...input, env: { XDG_STATE_HOME: join(input.dataDir, "state") } }, io)).toBe(1);
    expect(err.join("\n")).toContain("refusing to write issues inside the data dir");
    expect(existsSync(join(input.dataDir, "state"))).toBe(false);
    expect(runServiceCommand({ ...input, sentinelOut: join(dir, "out"), dataDir: input.dataDir + "\nExecStartPre=/bin/true" }, io)).toBe(1);
    expect(err.join("\n")).toContain("line break or NUL");
    expect(existsSync(join(dir, "out"))).toBe(false);
  });

  it("uses the installed Linux CLI, with a checkout fallback when Sentinel is unavailable", () => {
    const sentinelOut = join(dir, "health");
    const input = { ...base(), sentinel: true, sentinelOut, script: "/src/ai-bot/server/ai-bot.ts", exists: (value: string) => value.startsWith("/opt/AI Bot/"), hasSentinel: () => true };
    expect(runServiceCommand(input, io)).toBe(0);
    const unit = readFileSync(join(sentinelOut, "ai-bot-sentinel.service"), "utf8");
    expect(unit).toContain('"/opt/AI Bot/ai-bot"');
    expect(unit).toContain('"/opt/AI Bot/resources/server/ai-bot.js"');
    expect(unit).toContain("ELECTRON_RUN_AS_NODE=1");
    expect(unit).not.toContain("ai-bot.ts");
    expect(runServiceCommand({ ...input, hasSentinel: () => false }, io)).toBe(0);
    const fallback = readFileSync(join(sentinelOut, "ai-bot-sentinel.service"), "utf8");
    expect(fallback).not.toContain("ELECTRON_RUN_AS_NODE");
    expect(fallback).toContain("--experimental-strip-types");
    expect(out.join("\n")).toContain("if either moves (a new checkout, a Node upgrade), run this again");
  });
});
