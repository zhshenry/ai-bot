import { mkdirSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { readRegistry } from "./testing/registry.ts";

it("pins the continuous chat's working directory on its first turn and refuses legacy folder overrides", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const evidence: unknown[] = [];
  const api = async (method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = { status: response.status, body: await response.json() as any };
    // Pairing credentials stay inside this disposable test, never in evidence.
    if (!path.startsWith("/api/auth/")) evidence.push({ method, path, body, result });
    return result;
  };
  const control = async (args: string[]) => {
    const result = await runControlAiBot([...args, "--url", fixture.info.url]) as any;
    evidence.push({ command: args, result });
    return result;
  };
  try {
    const original = join(fixture.info.dataDir, "original");
    const chosen = join(fixture.info.dataDir, "chosen");
    const later = join(fixture.info.dataDir, "later");
    for (const folder of [original, chosen, later]) mkdirSync(folder);
    const file = join(chosen, "README.md");
    writeFileSync(file, "Fixture project\n");
    const { bot } = (await api("POST", "/api/bots", { name: "Folder fixture" })).body;
    expect((await api("PATCH", `/api/bots/${bot.id}`, { cwd: original })).status).toBe(200);
    const ordinary = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Default at first turn" });
    expect(ordinary.status).toBe(200);
    expect(ordinary.body.task.threadId).toBe(bot.threadId);
    expect(ordinary.body.task).not.toHaveProperty("cwd");
    const threadId = bot.threadId;
    const persisted = () => readRegistry(fixture.info.dataDir).bots.find((item: any) => item.id === bot.id);
    expect(persisted().cwd).toBe(original);

    const beforeInvalid = persisted().tasks.length;
    for (const cwd of [chosen, "relative/path", join(chosen, "missing"), file, 7, [], null, ""]) {
      expect((await api("POST", `/api/bots/${bot.id}/tasks`, { cwd })).status).toBe(400);
    }
    expect(persisted().tasks).toHaveLength(beforeInvalid);
    expect(persisted().threadId).toBe(threadId);
    expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { cwd: later })).status).toBe(400);
    const run = async (text: string) => {
      await control(["send", "--bot", bot.id, "--task", threadId, "--text", text]);
      expect((await control(["wait", "--bot", bot.id, "--task", threadId, "--timeout", "30"])).status).toBe("settled");
      const trace = readFileSync(fixture.turnPromptsPath, "utf8").trim().split("\n")
        .map(line => JSON.parse(line)).findLast(row => row.threadId === threadId);
      expect(trace?.driverKind).toBe("pi-agent");
      expect(realpathSync(trace.cwd)).toBe(realpathSync(original));
      evidence.push({ receipt: { cwd: trace.cwd, threadId: trace.threadId } });
    };
    await run("Check the selected project");
    expect((await api("PATCH", `/api/bots/${bot.id}/tasks/${threadId}`, { cwd: later })).status).toBe(400);
    expect((await api("PATCH", `/api/bots/${bot.id}`, { cwd: later })).status).toBe(200);
    await run("Continue in the same project");
    expect(persisted().tasks.find((task: any) => task.threadId === threadId).cwd).toBe(original);
    expect(persisted().cwd).toBe(later);
    const history = await api("GET", `/api/threads/${threadId}/messages?limit=10`);
    expect(history.status).toBe(200);
    expect(history.body.messages.filter((message: any) => message.role === "user").map((message: any) => message.text))
      .toEqual(["Check the selected project", "Continue in the same project"]);

    const pairing = (await api("POST", "/api/auth/pairing", { scopes: ["client"] })).body;
    const session = (await api("POST", "/api/auth/pair", { code: pairing.code, label: "Chat-only fixture" })).body;
    expect(typeof session.token).toBe("string");
    const beforeClient = persisted().tasks.length;
    const clientOverride = await api("POST", `/api/bots/${bot.id}/tasks`, { cwd: chosen }, session.token);
    expect(clientOverride.status).toBe(400);
    expect(await api("POST", `/api/bots/${bot.id}/tasks`, { cwd: "missing" }, session.token)).toEqual(clientOverride);
    expect(persisted().tasks).toHaveLength(beforeClient);
    expect(await api("POST", `/api/bots/${bot.id}/tasks`, {}, session.token))
      .toMatchObject({ status: 200, body: { task: { threadId } } });
    expect(persisted().tasks).toHaveLength(beforeClient);
  } finally {
    const evidencePath = `${fixture.info.logPath}.task-cwd.json`;
    writeFileSync(evidencePath, JSON.stringify({ fixture: fixture.info, evidence }, null, 2));
    console.info(JSON.stringify({ evidencePath, logPath: fixture.info.logPath }));
    await fixture.close();
  }
}, 90_000);
