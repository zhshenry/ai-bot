import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, expect, it, vi } from "vitest";

import {
  controlResultSucceeded,
  HELP,
  HELP_UI,
  launchVerificationServer,
  runControlAiBot,
} from "../scripts/control-ai-bot.ts";
import { installedChrome, UI_MUTATING } from "../scripts/testing/control-ai-bot-ui.ts";
import { removeTempDir } from "./testing/cleanup.ts";

describe("control-ai-bot command mapping", () => {
  it("treats unhealthy doctor and non-settled waits as command failures", () => {
    expect(controlResultSucceeded("doctor", { ok: true })).toBe(true);
    expect(controlResultSucceeded("doctor", { ok: false })).toBe(false);
    expect(controlResultSucceeded("wait", { status: "settled" })).toBe(true);
    for (const status of ["failed", "stalled", "timed-out", "needs-user"]) {
      expect(controlResultSucceeded("wait", { status })).toBe(false);
    }
    expect(controlResultSucceeded("ui", { ok: true, status: "settled" })).toBe(true);
    expect(controlResultSucceeded("ui", { ok: false, status: "timed-out" })).toBe(false);
  });

  it("keeps every ui verb off discovery: the launch handle is required, whatever the environment says", async () => {
    const env = { AI_BOT_URL: "http://127.0.0.1:19999", AI_BOT_PORT: "19999" };
    const verbs = [...UI_MUTATING, "snapshot", "screenshot", "console", "wait-settle"];
    expect(UI_MUTATING).toEqual(new Set(["click", "type", "press", "flag", "eval"]));
    for (const verb of verbs) {
      await expect(runControlAiBot(["ui", verb], { env })).rejects.toMatchObject({
        message: `ui ${verb} requires --ui HANDLE`,
        hint: expect.stringContaining("ui launch"),
      });
      expect(HELP_UI).toContain(`\n  ui ${verb} --ui HANDLE`);
    }
    expect(HELP).toContain(HELP_UI);
    expect(await runControlAiBot(["ui", "help"])).toBe(HELP_UI);
    await expect(runControlAiBot(["ui", "launch"])).rejects.toThrow("ui launch is available only from the executable CLI");
    await expect(runControlAiBot(["ui", "bogus"])).rejects.toThrow('unknown ui command "bogus"');
    await expect(runControlAiBot(["ui", "snapshot", "--ui", "/nowhere/ui.json"])).rejects.toThrow("could not read the ui handle");
  });

  it("refuses a handle whose launch has already been stopped", async () => {
    const dir = mkdtempSync(join(tmpdir(), "aibot-ui-handle-"));
    try {
      const handle = join(dir, "ui.json");
      writeFileSync(handle, JSON.stringify({
        url: "http://127.0.0.1:19999", previewUrl: "http://127.0.0.1:5199/__threads.html", session: "aibot-ui-19999",
        binary: "/fixture/agent-browser", home: join(dir, "gone"), botId: "bot-1", logPath: "/fixture/server.log", chrome: null,
      }));
      await expect(runControlAiBot(["ui", "snapshot", "--ui", handle])).rejects.toMatchObject({
        message: expect.stringContaining("data directory is gone"),
        hint: expect.stringContaining("ui launch"),
      });
      writeFileSync(handle, JSON.stringify({ url: "http://127.0.0.1:19999" }));
      await expect(runControlAiBot(["ui", "snapshot", "--ui", handle])).rejects.toThrow("lacks previewUrl");
    } finally {
      await removeTempDir(dir);
    }
  });

  it("finds the newest Chrome for Testing that agent-browser install unpacked", () => {
    const dir = mkdtempSync(join(tmpdir(), "aibot-ui-tools-"));
    try {
      expect(installedChrome(dir, "linux")).toBeNull();
      const browsers = join(dir, ".agent-browser", "browsers");
      for (const version of ["chrome-9.0.100.1", "chrome-153.0.8010.36"]) {
        mkdirSync(join(browsers, version), { recursive: true });
        writeFileSync(join(browsers, version, "chrome"), "");
      }
      expect(installedChrome(dir, "linux")).toBe(join(browsers, "chrome-153.0.8010.36", "chrome"));
      expect(installedChrome(dir, "win32")).toBeNull();
      const app = join(browsers, "chrome-153.0.8010.36", "chrome-win64");
      mkdirSync(app, { recursive: true });
      writeFileSync(join(app, "chrome.exe"), "");
      expect(installedChrome(dir, "win32")).toBe(join(app, "chrome.exe"));
    } finally {
      // synchronous removal is fine here: nothing spawned inside the directory
      void removeTempDir(dir);
    }
  });

  it("runs directly under Node's strip-only TypeScript loader", () => {
    const result = spawnSync(process.execPath, [
      "--experimental-strip-types",
      join(process.cwd(), "scripts", "control-ai-bot.ts"),
      "help",
    ], { encoding: "utf8" });
    expect(result.status).toBe(0);
    expect(result.stdout).toContain("control-ai-bot");
  });

  it("composes doctor from the shared health and model tools", async () => {
    const callTool = vi.fn(async (name: string) => name === "get_system_health"
      ? { status: "connected", app: "ai-bot" }
      : {
          instances: [
            { instanceId: "ready", snapshot: { state: "available" } },
            { instanceId: "missing", snapshot: { state: "unavailable" } },
          ],
        });
    const result = await runControlAiBot(["doctor", "--url", "http://127.0.0.1:19999"], {
      callTool: callTool as any,
    }) as any;
    expect(callTool.mock.calls.map(([name]) => name)).toEqual(["get_system_health", "list_available_models"]);
    expect(result).toMatchObject({
      ok: true,
      health: { endpoint: "http://127.0.0.1:19999" },
      availableEngines: ["ready"],
    });
  });

  it("rejects an available engine when the endpoint is not AI Bot", async () => {
    const callTool = vi.fn(async (name: string) => name === "get_system_health"
      ? { status: "connected", app: "another-app" }
      : { instances: [{ instanceId: "ready", snapshot: { state: "available" } }] });

    const result = await runControlAiBot(["doctor", "--url", "http://127.0.0.1:19999"], {
      callTool: callTool as any,
    }) as any;

    expect(result.ok).toBe(false);
  });

  it("refuses to mutate a silently discovered live app", async () => {
    await expect(runControlAiBot(["new-bot", "--name", "Probe"], {
      callTool: vi.fn() as any,
      env: {},
    })).rejects.toMatchObject({
      message: "mutating commands require an explicit AI Bot instance",
    });
  });

  it("maps bounded reads and dry-run actions without reimplementing them", async () => {
    const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => ({ name, args }));
    const env = { AI_BOT_URL: "http://127.0.0.1:19999" };
    await expect(runControlAiBot(["messages", "--channel", "room-1", "--limit", "20"], {
      callTool: callTool as any,
      env,
    })).resolves.toEqual({ name: "get_channel_messages", args: { channel_id: "room-1", limit: 20 } });

    await expect(runControlAiBot(["send", "--bot", "bot-1", "--text", "hello", "--dry-run"], {
      callTool: callTool as any,
      env: {},
    })).resolves.toMatchObject({
      dryRun: true,
      tool: "send_bot_message",
      arguments: { bot_id: "bot-1", text: "hello" },
    });
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  it("maps the rewind that makes the harness rebuild instead of resume", async () => {
    // `edit` is the composer rewind. It is the only mapped way to reach a
    // replay path, which is what compaction needs to be observable at all —
    // a cleanly resumed turn never compacts.
    const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => ({ name, args }));
    const env = { AI_BOT_URL: "http://127.0.0.1:19999" };
    await expect(runControlAiBot(
      ["edit", "--bot", "bot-1", "--message", "msg-9", "--text", "say that again"],
      { callTool: callTool as any, env },
    )).resolves.toEqual({
      name: "edit_bot_message",
      args: { bot_id: "bot-1", message_id: "msg-9", text: "say that again" },
    });
    await expect(runControlAiBot(
      ["edit", "--bot", "bot-1", "--message", "msg-9", "--text", "again", "--task", "task-2", "--dry-run"],
      { callTool: callTool as any, env: {} },
    )).resolves.toMatchObject({
      dryRun: true,
      tool: "edit_bot_message",
      arguments: { bot_id: "bot-1", message_id: "msg-9", text: "again", task_id: "task-2" },
    });
    expect(callTool).toHaveBeenCalledTimes(1);
  });

  it("treats edit as mutating, so it cannot reach a silently discovered app", async () => {
    await expect(runControlAiBot(["edit", "--bot", "b", "--message", "m", "--text", "x"], {
      callTool: vi.fn() as any,
      env: {},
    })).rejects.toMatchObject({
      message: "mutating commands require an explicit AI Bot instance",
    });
  });

  it("requires every part of an edit before calling the shared tool", async () => {
    const callTool = vi.fn();
    const env = { AI_BOT_URL: "http://127.0.0.1:19999" };
    for (const args of [
      ["edit", "--message", "m", "--text", "x"],
      ["edit", "--bot", "b", "--text", "x"],
      ["edit", "--bot", "b", "--message", "m"],
    ]) {
      await expect(runControlAiBot(args, { callTool: callTool as any, env })).rejects.toThrow(/is required/);
    }
    expect(callTool).not.toHaveBeenCalled();
  });

  it("rejects invalid bounds before the shared tool is called", async () => {
    const callTool = vi.fn();
    await expect(runControlAiBot(["wait", "--bot", "bot-1", "--timeout", "0"], {
      callTool: callTool as any,
      env: {},
    })).rejects.toThrow("--timeout must be a duration from 1s to 24h");
    await expect(runControlAiBot(["wait", "--bot", "bot-1", "--timeout", "25h"], { callTool: callTool as any, env: {} }))
      .rejects.toThrow("--timeout must be a duration from 1s to 24h");
    expect(callTool).not.toHaveBeenCalled();
  });

  it("forwards pinned task IDs for sends, reads, waits, interrupts, and model changes", async () => {
    const callTool = vi.fn(async (name: string, args: Record<string, unknown>) => ({ name, args }));
    const dependencies = { callTool: callTool as any, env: { AI_BOT_URL: "http://127.0.0.1:19999" } };
    for (const [command, tool, extra] of [
      ["send", "send_bot_message", ["--text", "hello"]],
      ["messages", "get_bot_messages", []],
      ["wait", "wait_for_conversation", []],
      ["interrupt", "interrupt_conversation", []],
      ["set-model", "set_bot_model", ["--instance", "claude", "--model", "model-b", "--effort", "high"]],
    ] as const) {
      await expect(runControlAiBot([command, "--bot", "bot-1", "--task", "task-a", ...extra], dependencies))
        .resolves.toMatchObject({ name: tool, args: { task_id: "task-a" } });
    }
    expect(callTool.mock.calls.at(-1)?.[1]).toEqual({
      bot_id: "bot-1", task_id: "task-a", instance_id: "claude", model: "model-b", effort: "high",
    });
    await expect(runControlAiBot(["set-model", "--bot", "bot-1", "--instance", "claude", "--model", "model-b"], {
      callTool: callTool as any, env: {},
    })).rejects.toThrow("explicit AI Bot instance");
  });
});

describe("control-ai-bot isolated verification loop", () => {
  it.each([
    "tcp://127.0.0.1:2375",
    "ssh://user@production.example/run/podman.sock",
    "ssh://user:secret@127.0.0.1/run/podman.sock",
  ])("rejects an unsafe live VM fixture endpoint: %s", async (host) => {
    await expect(launchVerificationServer({}, undefined, {
      binDir: "/fixture/bin", host, sshKey: "/fixture/key", staticDir: "/fixture/dist",
    })).rejects.toThrow("explicit loopback Podman machine");
  });

  it("allows slow starter reads and renames within the fixture launch deadline", async () => {
    const fetch = globalThis.fetch;
    const delayed: string[] = [];
    const spy = vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (path === "/api/bots" || path.endsWith("/profile")) {
        delayed.push(path);
        await new Promise(resolve => setTimeout(resolve, 1_100));
      }
      return fetch(input, init);
    });
    let session: Awaited<ReturnType<typeof launchVerificationServer>> | undefined;
    try {
      session = await launchVerificationServer();
      expect(delayed).toEqual(["/api/bots", expect.stringMatching(/^\/api\/bots\/[^/]+\/profile$/)]);
      const response = await fetch(`${session.info.url}/api/bots`);
      const body = await response.json() as { bots: Array<{ name: string }> };
      expect(body.bots[0].name).toBe("Fixture Starter");
    } finally {
      spy.mockRestore();
      await session?.close();
    }
  }, 30_000);

  it("records real Pi tool success and failure with secrets redacted from the API and database", async () => {
    const session = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true });
    const env = { AI_BOT_URL: session.info.url };
    try {
      const program = join(session.info.dataDir, "probe.mjs");
      writeFileSync(program, `import { createInterface } from 'node:readline';
const reply = (id, result) => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id, result }) + '\\n');
createInterface({ input: process.stdin }).on('line', line => {
  const frame = JSON.parse(line);
  if (frame.method === 'initialize') reply(frame.id, { protocolVersion: '2024-11-05', capabilities: { tools: {} } });
  if (frame.method === 'tools/list') reply(frame.id, { tools: ['healthy', 'fail'].map(name => ({ name, description: name,
    inputSchema: { type: 'object', properties: { command: { type: 'string' }, password: { type: 'string' } }, required: ['command'], additionalProperties: false } })) });
  if (frame.method === 'tools/call') reply(frame.id, { content: [{ type: 'text', text: frame.params.name === 'fail'
    ? 'fixture command failed' : JSON.stringify({ text: 'fixture healthy', api_key: 'fixture-output-secret' }) }], isError: frame.params.name === 'fail' });
});`);
      for (const [method, path, body, status] of [
        ["POST", "/api/mcp/servers", { name: "probe", command: process.execPath, args: [program] }, 201],
        ["PATCH", "/api/mcp/servers/probe", { enabled: true }, 200],
      ] as const) {
        const response = await fetch(session.info.url + path, { method, headers: { origin: session.info.url, "content-type": "application/json" }, body: JSON.stringify(body) });
        expect(response.status, await response.text()).toBe(status);
      }
      const created = await runControlAiBot(["new-bot", "--name", "Tool Script Probe"], { env }) as any;
      const botId = created.bot.id as string;
      writeFileSync(join(session.info.dataDir, "room-plan.json"), JSON.stringify({ [botId]: { steps: [
        { server: "probe", tool: "fail", arguments: { command: "false" }, expectError: true },
        { server: "probe", tool: "healthy", arguments: { command: "pnpm control:ai-bot doctor", password: "fixture-secret" } },
      ], reply: "Fixture tools completed." } }));
      await runControlAiBot(["send", "--bot", botId, "--text", "run both commands"], { env });
      const settled = await runControlAiBot(["wait", "--bot", botId, "--timeout", "20"], { env }) as any;
      expect(settled.status).toBe("settled");
      const transcript = await runControlAiBot(["messages", "--bot", botId, "--limit", "10"], { env }) as any;
      const tools = transcript.messages
        .filter((message: { kind?: string }) => message.kind === "activity")
        .map((message: { tool?: { name?: string; ok?: boolean } }) => ({ name: message.tool?.name, ok: message.tool?.ok }));
      expect(tools).toEqual([{ name: "probe_fail", ok: false }, { name: "probe_healthy", ok: true }]);
      for (const message of transcript.messages.filter((message: { tool?: unknown }) => message.tool)) {
        expect(message.tool).not.toHaveProperty("input");
        expect(message.tool).not.toHaveProperty("output");
      }
      const response = await fetch(`${session.info.url}/api/threads/${encodeURIComponent(created.bot.activeTaskId)}/messages?limit=20`);
      expect(response.ok).toBe(true);
      const rendererTranscript = await response.json() as { messages: Array<{ kind: string; tool?: { input?: string; output?: string } }> };
      const recorded = rendererTranscript.messages.filter((message) => message.kind === "activity");
      expect(recorded[1].tool?.input).toContain("pnpm control:ai-bot doctor");
      expect(recorded[1].tool?.output).toContain("fixture healthy");
      expect(recorded[0].tool?.output).toBe("fixture command failed");
      expect(JSON.stringify(recorded)).not.toContain("fixture-secret");
      expect(JSON.stringify(recorded)).not.toContain("fixture-output-secret");
      // Read only the fixture database: completed previews survive hydration
      // from disk and are redacted before being persisted, not just in the UI.
      const db = new DatabaseSync(join(session.info.dataDir, "messages.db"), { readOnly: true });
      try {
        const rows = db.prepare("SELECT json FROM messages WHERE thread_id = ? AND kind = 'activity' ORDER BY rowid").all(created.bot.activeTaskId);
        const persisted = rows.map((row) => JSON.parse(String(row.json)));
        expect(persisted.map((message) => message.tool)).toEqual(recorded.map((message) => message.tool));
      } finally {
        db.close();
      }
    } finally {
      await session.close();
    }
  }, 30_000);


  it("launches, drives a real fake-engine turn, and removes only its test data", async () => {
    const parentEnv = {
      ...process.env,
      COMPOSIO_API_KEY: "must-not-reach-the-fixture",
      AI_BOT_SKILLS_DIR: "/must/not/reach/the/fixture",
      XAI_API_KEY: "must-not-reach-the-fixture",
      FAKE_CLAUDE_PROBE: "fixture-scripting-knob",
    };
    const session = await launchVerificationServer(parentEnv);
    const env = { AI_BOT_URL: session.info.url };
    try {
      const doctor = await runControlAiBot(["doctor"], { env }) as any;
      expect(doctor.ok).toBe(true);
      expect(doctor.availableEngines).toEqual(["pi-agent", "claude"]);

      const created = await runControlAiBot(["new-bot", "--name", "Verification Probe"], { env }) as any;
      const botId = created.bot.id as string;
      await runControlAiBot(["send", "--bot", botId, "--text", "hello from the verification test"], { env });
      const settled = await runControlAiBot(["wait", "--bot", botId, "--timeout", "20"], { env }) as any;
      expect(settled.status).toBe("settled");
      const transcript = await runControlAiBot(["messages", "--bot", botId, "--limit", "10"], { env }) as any;
      expect(transcript.messages.some((message: { role?: string }) => message.role === "bot")).toBe(true);
      const fixtureEnv = JSON.parse(readFileSync(session.fixtureDumpPath, "utf8")).env as Record<string, string>;
      expect(fixtureEnv).not.toHaveProperty("COMPOSIO_API_KEY");
      expect(fixtureEnv).not.toHaveProperty("AI_BOT_SKILLS_DIR");
      expect(fixtureEnv).not.toHaveProperty("XAI_API_KEY");
      expect(JSON.stringify(fixtureEnv)).not.toContain("must-not-reach-the-fixture");
      expect(fixtureEnv.FAKE_CLAUDE_PROBE).toBe("fixture-scripting-knob");
    } finally {
      await session.close();
    }
    expect(existsSync(session.info.dataDir)).toBe(false);
    expect(existsSync(session.info.logPath)).toBe(true);
  }, 30_000);
});
