import { type ChildProcess, spawn } from "node:child_process";
import { closeSync, openSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { afterEach, expect, it } from "vitest";

import { launchVerificationServer, runControlAiBot, verificationServerArgs, verificationServerEnvironment, type VerificationServer } from "../scripts/control-ai-bot.ts";
import { ROUTINE_SUPERSEDED } from "./routine-execution.ts";
import { waitForExit } from "./testing/cleanup.ts";
import { readHandoffs } from "./testing/handoff-rows.ts";

let fixture: VerificationServer | undefined;
let restarted: ChildProcess | undefined;
afterEach(async () => {
  await waitForExit(restarted, { signal: "SIGTERM" });
  await fixture?.close();
});

it("starts the next scheduled run of a routine whose sign-in nobody answered, and stops the old wait", async () => {
  fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { url, dataDir, logPath } = fixture.info;
  const raw = async (method: string, path: string, body?: unknown, token?: string) => {
    const response = await fetch(url + path, {
      method, headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : { origin: url }) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    return { status: response.status, body: await response.json() as any };
  };
  const api = async (method: string, path: string, body?: unknown) => {
    const { status, body: value } = await raw(method, path, body);
    expect(status, `${method} ${path}: ${JSON.stringify(value)}`).toBeLessThan(300);
    return value;
  };
  const runs = async () => (await api("GET", "/api/routines")).runs as any[];
  const messages = async (threadId: string) => (await api("GET", `/api/threads/${threadId}/messages?limit=100`)).messages as any[];
  const bot = (await runControlAiBot(["new-bot", "--name", "Morning bot", "--url", url]) as any).bot;
  writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: {
    gateFile: join(dataDir, "{{threadId}}.gate"), reply: "Morning check finished.",
  } }));
  await api("PATCH", "/api/config", { features: { browser: true } });
  await api("PATCH", `/api/bots/${bot.id}`, { computer: "browser" });
  const { routine } = await api("POST", "/api/routines", {
    name: "Morning check", prompt: "Sign in to the site and check the dashboard.", botId: bot.id,
    timing: { type: "exact" }, schedule: { type: "cron", expression: "30 7 * * 1-5", timeZone: "Europe/London" },
  });

  const { run: first } = await api("POST", `/api/routines/${routine.id}/run`);
  await expect.poll(async () => (await runs()).find((run) => run.id === first.id)?.status, { timeout: 15_000 }).toBe("running");
  const threadId = (await runs()).find((run) => run.id === first.id).threadId as string;
  let launch: any;
  await expect.poll(() => {
    try { launch = JSON.parse(readFileSync(fixture!.turnTracePath + "." + createHash("sha256").update(threadId).digest("hex"), "utf8")); return true; } catch { return false; }
  }, { timeout: 15_000 }).toBe(true);
  const asked = await raw("POST", "/api/internal/request-sign-in", { site: "example.com" }, launch.integrations.agents.env.AI_BOT_COMMS_TOKEN);
  expect(asked.status, JSON.stringify(asked.body)).toBe(201);
  writeFileSync(join(dataDir, `${threadId}.gate`), "finish");
  await expect.poll(async () => (await runs()).find((run) => run.id === first.id)?.status, { timeout: 15_000 }).toBe("waiting");
  expect((await runs()).find((run) => run.id === first.id).waitingSince).toEqual(expect.any(Number));
  expect(readHandoffs(dataDir).find((node) => node.threadId === threadId)).toMatchObject({ status: "waiting", cards: [asked.body.messageId] });

  // A day later, with nobody having answered: the stopped server's own store says so, then it starts again.
  await waitForExit(fixture.child, { signal: "SIGTERM" });
  const file = join(dataDir, "routines.json");
  const disk = JSON.parse(readFileSync(file, "utf8"));
  const dueAt = Date.now() - 1_000;
  disk.routines.find((row: any) => row.id === routine.id).nextRunAt = dueAt;
  disk.runs.find((run: any) => run.id === first.id).waitingSince = dueAt - 24 * 60 * 60_000;
  writeFileSync(file, JSON.stringify(disk));
  const log = openSync(logPath, "a", 0o600);
  const env = verificationServerEnvironment({}, dataDir, Number(new URL(url).port));
  restarted = spawn(process.execPath, verificationServerArgs(env), {
    cwd: fileURLToPath(new URL("..", import.meta.url)), env, stdio: ["ignore", log, log],
  });
  closeSync(log);

  await expect.poll(async () => {
    try { return (await runs()).find((run) => run.id === first.id)?.status; } catch { return "starting"; }
  }, { timeout: 20_000 }).toBe("cancelled");
  const old = (await runs()).find((run) => run.id === first.id);
  expect(old).toMatchObject({ error: ROUTINE_SUPERSEDED });
  await expect.poll(async () => (await runs()).find((run) => run.id !== first.id)?.status, { timeout: 15_000 }).toBe("running");
  const next = (await runs()).find((run) => run.id !== first.id);
  expect(next).toMatchObject({ routineId: routine.id, triggerSource: "schedule", scheduledFor: dueAt });
  expect(next.threadId).not.toBe(threadId);
  const saved = (await api("GET", "/api/routines")).routines.find((row: any) => row.id === routine.id);
  expect(saved.skippedRuns).toBeUndefined();
  expect(saved.nextRunAt).toBeGreaterThan(Date.now());

  // The old conversation's question is closed, and answering it now resumes nothing.
  expect(readHandoffs(dataDir).find((node) => node.threadId === threadId)?.status).toBe("cancelled");
  expect((await messages(threadId)).find((message) => message.kind === "signin")?.signIn).toMatchObject({ stopped: true });
  const late = await raw("POST", `/api/bots/${bot.id}/sign-in-cards/${asked.body.messageId}/done`, { threadId });
  expect(late.status).toBe(409);
  expect(late.body).toEqual({ error: "This request has stopped." });
  expect((await messages(threadId)).find((message) => message.kind === "signin")?.signIn?.resumed).toBeUndefined();
  // Where the routine reports, the line that named the sign-in no longer says it needs the person.
  const named = (await messages(old.resultsThreadId)).find((message) => message.automation?.runId === first.id);
  expect(named).toMatchObject({ kind: "text", text: "I need you to sign in to example.com.", automation: { copyOf: asked.body.messageId } });
  await expect.poll(async () => (await messages(old.resultsThreadId)).find((message) => message.id === named.id)?.automation?.needsYou, { timeout: 15_000 })
    .toBeUndefined();

  writeFileSync(join(dataDir, `${next.threadId}.gate`), "finish");
  await expect.poll(async () => (await runs()).find((run) => run.id === next.id)?.status, { timeout: 15_000 }).toBe("completed");
}, 90_000);
