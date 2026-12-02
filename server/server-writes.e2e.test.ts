// The real server killed in the middle of a turn: what the files hold is what a later start reads.
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { join } from "node:path";
import { afterEach, expect, it } from "vitest";

import { launchVerificationServer, runControlAiBot, type VerificationServer } from "../scripts/control-ai-bot.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { hostTimeout } from "./testing/host-timeout.ts";
import { storedThread } from "./testing/registry.ts";

let fixture: VerificationServer | undefined;
afterEach(async () => {
  await fixture?.close();
  fixture = undefined;
});

const read = (path: string) => {
  try { return readFileSync(path, "utf8"); } catch { return ""; }
};
const json = (path: string) => {
  try { return JSON.parse(readFileSync(path, "utf8")); } catch { return null; }
};

it.each(["SIGKILL", "SIGTERM"] as const)("a turn and a routine run cut by %s keep everything saved so far", async (signal) => {
  fixture = await launchVerificationServer({ ...process.env, FAKE_CLAUDE_MODE: "hang" });
  const { url, dataDir } = fixture.info;
  const cli = (...args: string[]) => runControlAiBot([...args, "--url", url]) as Promise<any>;
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${url}${path}`, { method, headers: { "content-type": "application/json", origin: url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    expect(response.status, path).toBeLessThan(300);
    return await response.json() as any;
  };
  const { bot } = await cli("new-bot", "--name", "Talks");
  const { bot: worker } = await cli("new-bot", "--name", "Works");
  const task = (id: string, threadId: string) => storedThread(dataDir, id, threadId);

  const { routine } = await api("POST", "/api/routines", { name: "Morning", prompt: "Summarise.", botId: worker.id, enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } });
  const { run } = await api("POST", `/api/routines/${routine.id}/run`);
  const savedRun = () => (json(join(dataDir, "routines.json")) as { runs?: any[] } | null)?.runs?.find((row) => row.id === run.id);
  await expect.poll(() => savedRun()?.status, { timeout: hostTimeout(30_000) }).toBe("running");

  await expect.poll(() => JSON.stringify(json(fixture!.fixtureDumpPath)?.prompt ?? ""), { timeout: hostTimeout(30_000) }).toContain("Summarise");
  await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", "Plan the offsite");
  await expect.poll(() => Object.keys(task(bot.id, bot.activeTaskId)?.resumeCursors ?? {}).length, { timeout: hostTimeout(30_000) }).toBe(1);

  await expect.poll(() => JSON.stringify(json(fixture!.fixtureDumpPath)?.prompt ?? ""), { timeout: hostTimeout(30_000) }).toContain("Plan the offsite");
  await waitForExit(fixture.child, { signal });

  const saved = task(bot.id, bot.activeTaskId);
  expect(saved.title).toBe("Plan the offsite");
  expect(saved.askedAt).toEqual(expect.any(Number));
  expect(saved.cwd).toEqual(expect.any(String));
  expect(saved.resumeCursors["pi-agent"]).toEqual(expect.any(String));
  expect(savedRun()).toMatchObject({ status: "running", threadId: expect.any(String) });

  const db = new DatabaseSync(join(dataDir, "messages.db"), { readOnly: true });
  try {
    const ask = db.prepare("SELECT id FROM messages WHERE thread_id = ? AND json_extract(json, '$.text') = ?").get(bot.activeTaskId, "Plan the offsite");
    expect(ask).toMatchObject({ id: expect.any(String) });
  } finally { db.close(); }
  if (signal === "SIGTERM") {
    const log = read(join(dataDir, "events", `${bot.activeTaskId}.ndjson`)).trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
    expect(log.filter(event => event.type === "session.started").map(event => event.sessionId)).toContain(saved.resumeCursors["pi-agent"]);
  }
}, hostTimeout(90_000));
