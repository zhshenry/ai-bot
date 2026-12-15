import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { removeTempDir } from "./testing/cleanup.ts";

type Bot = { id: string; activeTaskId: string };
type Turn = { threadId: string; model: string; text: string; messages: unknown[]; approvalMode?: string;
  integrations: Record<string, { env: Record<string, string> }> };
const withBrowser = process.platform !== "win32";
const itAutoThisComputer = process.platform === "linux" ? it.skip : it;

async function createFixture(thisComputer = false) {
  const home = mkdtempSync(join(tmpdir(), "aibot-session-mounts-"));
  const browser = join(home, "agent-browser.mjs");
  const cua = join(home, "cua-connection.json");
  const session = await (async () => {
    try {
      if (withBrowser) writeFileSync(browser, [
        "#!/usr/bin/env node",
        'if (process.argv[2] === "session" && process.argv[3] === "list") process.stdout.write(JSON.stringify({ success: true, data: { sessions: [] } }));',
      ].join("\n"), { mode: 0o700 });
      if (thisComputer) writeFileSync(cua, JSON.stringify({
        mode: "embedded", status: "ready", socketPath: join(home, "cua.sock"),
        mcpCommand: join(home, "cua-driver"), mcpArgs: ["mcp"], mcpEnv: {},
      }), { mode: 0o600 });
      return await launchVerificationServer(thisComputer ? { AI_BOT_TEST_DESKTOP_CUA_CONNECTION: cua } : {}, undefined, undefined,
        withBrowser ? { binaryPath: browser, executablePath: browser } : undefined, undefined, { scripted: true });
    } catch (error) {
      await removeTempDir(home);
      throw error;
    }
  })();
  const { url, dataDir } = session.info;
  const gate = join(dataDir, "release");
  const cli = (...args: string[]) => runControlAiBot([...args, "--url", url]);
  const newBot = async (name: string) => {
    const { bot } = await cli("new-bot", "--name", name) as { bot: Bot };
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: { gateFile: gate, reply: "Fixture answer." } }));
    return bot;
  };
  const turns = (bot: Bot): Turn[] => existsSync(session.turnPromptsPath)
    ? readFileSync(session.turnPromptsPath, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line) as Turn)
      .filter(turn => turn.threadId === bot.activeTaskId) : [];
  const request = (method: string, path: string, body?: object, token?: string) => fetch(url + path, {
    method,
    headers: { "content-type": "application/json", ...(token ? { authorization: "Bearer " + token } : { origin: url }) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    signal: AbortSignal.timeout(15_000),
  });
  const finish = async (bot: Bot) => {
    writeFileSync(gate, "go");
    expect(await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId)).toMatchObject({ status: "settled" });
  };
  const hold = async (bot: Bot, text: string) => {
    rmSync(gate, { force: true });
    const count = turns(bot).length;
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text);
    await expect.poll(() => turns(bot).length, { timeout: 15_000 }).toBe(count + 1);
    const turn = turns(bot).at(-1)!;
    expect(turn.text).toContain(text);
    return turn;
  };
  const agents = async (token: string) => (await request("GET", "/api/internal/agents", undefined, token)).status;
  return { request, newBot, hold, finish, turns, agents, close: async () => {
    try { await session.close(); }
    finally { await removeTempDir(home); }
  } };
}

function capability(turn: Turn) {
  const mounted = turn.integrations.agents.env;
  const token = (mounted.AI_BOT_GATE_UPSTREAM ? JSON.parse(mounted.AI_BOT_GATE_UPSTREAM).env : mounted).AI_BOT_COMMS_TOKEN;
  expect(token).toMatch(/^[a-f0-9]{48}$/);
  return token as string;
}

async function checkMounts(thisComputer: boolean) {
  const f = await createFixture(thisComputer);
  try {
    const bot = await f.newBot("Warm Pi");
    for (const text of ["First question.", "Second question.", "Third question.", "Fourth question."]) {
      const turn = await f.hold(bot, text);
      expect(turn.model).toBe("fixture-model");
      expect(Object.keys(turn.integrations)).toEqual(expect.arrayContaining([
        "agents", ...(withBrowser ? ["browser"] : []), ...(thisComputer ? ["localComputer"] : []),
      ]));
      if (thisComputer) expect(turn.integrations.localComputer.env.AI_BOT_CONTROL_TOKEN).toMatch(/^[a-f0-9]{48}$/);
      await f.finish(bot);
    }
    const trace = f.turns(bot);
    expect(trace).toHaveLength(4);
    expect(JSON.stringify(trace.at(-1)!.messages)).toContain("First question.");
    expect(JSON.stringify(trace.at(-1)!.messages)).toContain("Fixture answer.");
    expect(new Set(trace.map(capability)).size).toBe(1);
  } finally { await f.close(); }
}

it("keeps Pi history and live mounts over successive turns", () => checkMounts(false), 120_000);
itAutoThisComputer("keeps Pi history and the Auto desktop mount over successive turns", () => checkMounts(true), 120_000);

it("honours a Pi conversation's credential only while a turn runs, and retires it on Stop, downgrade and deletion", async () => {
  const f = await createFixture();
  try {
    const bot = await f.newBot("Credential holder");
    expect((await f.request("PATCH", `/api/bots/${bot.id}`, { approvalMode: "full" })).status).toBe(200);
    const threadId = bot.activeTaskId;
    const token = capability(await f.hold(bot, "Warm up."));
    expect(await f.agents(token)).toBe(200);
    await f.finish(bot);
    expect(await f.agents(token)).toBe(401);

    const second = capability(await f.hold(bot, "Next question."));
    expect(second).toBe(token);
    expect(await f.agents(second)).toBe(200);
    await f.finish(bot);
    expect(await f.agents(second)).toBe(401);

    const interrupted = capability(await f.hold(bot, "Something long."));
    expect(interrupted).toBe(token);
    expect(await f.agents(interrupted)).toBe(200);
    expect((await f.request("POST", "/api/bots/" + bot.id + "/interrupt", { threadId })).status).toBe(200);
    expect(await f.agents(interrupted)).toBe(401);

    const resumed = await f.hold(bot, "Start again.");
    expect(resumed.approvalMode).toBe("full");
    const restarted = capability(resumed);
    expect(restarted).not.toBe(interrupted);
    expect(await f.agents(interrupted)).toBe(401);
    expect(await f.agents(restarted)).toBe(200);
    await f.finish(bot);

    const settings = `/api/bots/${bot.id}/tasks/${threadId}`;
    expect((await f.request("PATCH", settings, { approvalMode: "ask" })).status).toBe(200);
    const guarded = await f.hold(bot, "Ask first now.");
    expect(guarded.approvalMode).toBe("ask");
    const lowered = capability(guarded);
    expect(lowered).not.toBe(restarted);
    expect(await f.agents(restarted)).toBe(401);
    expect(await f.agents(lowered)).toBe(200);

    expect((await f.request("DELETE", "/api/bots/" + bot.id)).status).toBe(200);
    expect(await f.agents(lowered)).toBe(401);
  } finally { await f.close(); }
}, 120_000);
