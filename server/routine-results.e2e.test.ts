import { randomUUID } from "node:crypto";
import { readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";
import { readRegistry, writeRegistry } from "./testing/registry.ts";
import { piTaskFixture } from "./testing/pi-task-fixture.ts";

it("reports every run into the bot's main thread while fresh executions, approvals, deletion and unread stay reachable", async () => {
  const fixture = await launchVerificationServer(undefined, undefined, undefined, undefined, undefined, { scripted: true });
  const evidence: unknown[] = [{ fixture: fixture.info }];
  const api = async (method: string, path: string, body?: unknown, status = 200) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method, headers: { "content-type": "application/json", origin: fixture.info.url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBe(status);
    if (method !== "GET") evidence.push({ method, path, body, status: response.status, result: value });
    return value;
  };
  const control = (args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]);
  const runState = async (id: string) => (await api("GET", "/api/routines")).runs.find((run: any) => run.id === id);
  const messages = async (id: string) => (await api("GET", `/api/threads/${id}/messages?limit=100`)).messages as any[];
  try {
    expect((await control(["doctor"]) as any).ok).toBe(true);
    const { bot } = await control(["new-bot", "--name", "Results fixture"]) as any;
    const plan = (value: unknown) => writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [bot.id]: value }));
    const reportText = "Completed the isolated report.";
    plan({ reply: reportText });
    await api("PATCH", `/api/bots/${bot.id}`, { approvalMode: "ask" });
    const originalThread = (await api("GET", "/api/bots")).bots.find((candidate: any) => candidate.id === bot.id).threadId;
    const { routine } = await api("POST", "/api/routines", {
      name: "Persistent report", prompt: "Report this run's state.", botId: bot.id, enabled: false,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    }, 201);
    const completed: any[] = [];
    for (let index = 0; index < 2; index++) {
      const { run } = await api("POST", `/api/routines/${routine.id}/run`, undefined, 201);
      await expect.poll(async () => (await runState(run.id))?.status, { timeout: 15_000 }).toBe("completed");
      const finished = await runState(run.id);
      completed.push(finished);
      const trace = readFileSync(fixture.turnPromptsPath, "utf8").trim().split("\n").map(line => JSON.parse(line))
        .find(row => row.threadId === finished.threadId);
      expect(trace).toBeDefined();
      expect(trace.resumeCursor).toBeFalsy();
      expect(JSON.stringify(trace.messages.filter((entry: any) => entry.role === "assistant"))).not.toContain(reportText);
      evidence.push(await control(["wait", "--bot", bot.id, "--task", finished.threadId]));
      evidence.push(await control(["messages", "--bot", bot.id, "--task", finished.threadId, "--limit", "10"]));
    }
    const destination = completed[0].resultsThreadId;
    expect(destination).toBe(originalThread);
    expect(completed[1].resultsThreadId).toBe(destination);
    expect(completed[0].threadId).not.toBe(completed[1].threadId);
    const reports = (await messages(destination)).filter((message) => message.automation);
    expect(reports).toHaveLength(2);
    for (const run of completed) expect(reports.find((message) => message.automation.runId === run.id)).toMatchObject({
      role: "bot", kind: "text", text: reportText,
      automation: { name: "Persistent report", scheduledFor: run.scheduledFor, executionThreadId: run.threadId },
    });
    expect((await messages(destination)).some((message) => message.kind === "routine.run")).toBe(false);
    const currentBot = async () => (await api("GET", "/api/bots")).bots.find((candidate: any) => candidate.id === bot.id);
    const savedBot = await currentBot();
    expect(savedBot.threadId).toBe(originalThread);
    expect(savedBot.tasks.filter((task: any) => !task.routineRunId)).toHaveLength(1);
    expect(savedBot.tasks.some((task: any) => task.title.endsWith("· Results"))).toBe(false);
    expect(savedBot.tasks.find((task: any) => task.threadId === destination).unread, "plain reports need nothing from the person").toBe(false);
    for (const run of completed) expect(savedBot.tasks.find((task: any) => task.threadId === run.threadId))
      .toMatchObject({ routineRunId: run.id, unread: false, autoApprove: false, approvalMode: "ask" });

    await api("PATCH", `/api/routines/${routine.id}`, { resultsThreadId: completed[0].threadId }, 400);
    await api("POST", `/api/bots/${bot.id}/messages`, { threadId: completed[0].threadId, text: "Explain that completed report." }, 202);
    evidence.push(await control(["wait", "--bot", bot.id, "--task", completed[0].threadId]));
    await api("POST", `/api/routine-runs/${completed[0].id}/seen`);
    const promoted = (await currentBot()).tasks.find((task: any) => task.threadId === completed[0].threadId);
    expect(promoted.routineRunId).toBeUndefined();
    expect(promoted.unread).toBe(true);
    const live = completed[0].threadId as string;
    expect((await currentBot()).mainThreadId, "writing in another thread leaves the main one alone").toBe(originalThread);
    await api("PATCH", `/api/bots/${bot.id}`, { mainThreadChoice: live }, 400);
    expect((await currentBot()).mainThreadId).toBe(originalThread);
    const dedicated = live;
    await api("PATCH", `/api/routines/${routine.id}`, { resultsThreadId: dedicated });
    expect((await api("PATCH", `/api/routines/${routine.id}`, { name: "Retained destination" })).routine.resultsThreadId).toBe(dedicated);
    expect((await api("PATCH", `/api/routines/${routine.id}`, { resultsThreadId: null })).routine.resultsThreadId).toBeUndefined();
    const legacy = completed[1];
    await api("POST", `/api/bots/${bot.id}/messages`, { threadId: legacy.threadId, text: "Review the second report." }, 202);
    await control(["wait", "--bot", bot.id, "--task", legacy.threadId]);
    await api("PATCH", `/api/bots/${bot.id}/tasks/${legacy.threadId}`, { title: "Retained destination · Results" });
    await api("PATCH", `/api/routines/${routine.id}`, { resultsThreadId: legacy.threadId });
    const { run: moved } = await api("POST", `/api/routines/${routine.id}/run`, undefined, 201);
    expect(moved.resultsThreadId).toBe(originalThread);
    await expect.poll(async () => (await runState(moved.id))?.status, { timeout: 15_000 }).toBe("completed");
    expect((await api("GET", "/api/routines")).routines.find((candidate: any) => candidate.id === routine.id).resultsThreadId).toBeUndefined();
    expect((await currentBot()).tasks.some((task: any) => task.threadId === legacy.threadId)).toBe(true);
    expect((await messages(live)).filter((message) => message.automation)).toHaveLength(0);
    expect((await messages(originalThread)).filter((message) => message.automation)).toHaveLength(3);
    await api("PATCH", `/api/routines/${routine.id}`, { resultsThreadId: dedicated });

    plan({ steps: [{ tool: "run_cli", arguments: { application: "claude", task: "Report the fixture state." }, expectError: true }], reply: reportText });
    const { run: pending } = await api("POST", `/api/routines/${routine.id}/run`, undefined, 201);
    await expect.poll(async () => (await runState(pending.id))?.status, { timeout: 20_000 }).toBe("waiting");
    const active = await runState(pending.id);
    const approval = (await messages(active.threadId)).find((message) => message.card && !message.card.answered);
    expect(approval?.card.requestId).toBeTruthy();
    await expect.poll(async () => (await messages(dedicated)).find((message) => message.automation?.runId === pending.id), { timeout: 15_000 })
      .toMatchObject({ kind: "options", card: { tool: approval.card.tool, requestId: approval.card.requestId }, automation: { needsYou: true, executionThreadId: active.threadId } });
    expect((await currentBot()).tasks.find((task: any) => task.threadId === active.threadId)).toMatchObject({ routineRunId: pending.id, unread: false });

    await api("DELETE", `/api/bots/${bot.id}/tasks/${dedicated}`);
    const fallback = (await currentBot()).tasks.find((task: any) => task.threadId === active.threadId);
    expect(fallback.routineRunId).toBeUndefined();
    expect(fallback.unread).toBe(true);
    expect((await runState(pending.id)).resultsThreadId).toBe(dedicated);
    await api("POST", `/api/bots/${bot.id}/respond`, { threadId: active.threadId, requestId: approval.card.requestId, behavior: "deny" });
    plan({ reply: reportText });
    await expect.poll(async () => (await runState(pending.id))?.status, { timeout: 15_000 }).toBe("failed");
    expect((await messages(active.threadId)).find(message => message.card?.requestId === approval.card.requestId)?.card.answered).toBe("deny");
    const { run: replacement } = await api("POST", `/api/routines/${routine.id}/run`, undefined, 201);
    expect(replacement.resultsThreadId).toBe(originalThread);
    await expect.poll(async () => (await runState(replacement.id))?.status, { timeout: 15_000 }).toBe("completed");
    expect((await currentBot()).tasks.some((task: any) => task.threadId === dedicated)).toBe(false);
    await expect.poll(async () => (await messages(originalThread)).find((message) => message.automation?.runId === replacement.id)?.automation, { timeout: 15_000 })
      .toMatchObject({ executionThreadId: (await runState(replacement.id)).threadId });
    expect((await currentBot()).tasks.some((task: any) => task.title.endsWith("· Results") && task.threadId !== legacy.threadId)).toBe(false);
    evidence.push({ reports, final: await api("GET", "/api/routines"), bot: await currentBot(), fallback });
  } finally {
    const evidencePath = `${fixture.info.logPath}.results.json`;
    writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
    console.info(JSON.stringify({ logPath: fixture.info.logPath, evidencePath }));
    await fixture.close();
  }
}, 90_000);

it("reports a routine made in a chat into the bot's main thread, which writing in that chat does not move, not a new results thread", async () => {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true });
  const evidence: unknown[] = [{ fixture: fixture.info }];
  const planPath = join(fixture.info.dataDir, "room-plan.json");
  const api = async (method: string, path: string, body?: unknown, status = 200) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method, headers: { "content-type": "application/json", origin: fixture.info.url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBe(status);
    if (method !== "GET") evidence.push({ method, path, body, status: response.status, result: value });
    return value;
  };
  const cli = (...args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]) as Promise<any>;
  const messages = async (id: string) => (await api("GET", `/api/threads/${id}/messages?limit=100`)).messages as any[];
  try {
    const { bot } = await cli("new-bot", "--name", "Chat routine fixture");
    const first = bot.activeTaskId as string;
    const tasks = piTaskFixture(fixture.info.dataDir, async (method, path, body) => {
      const response = await fetch(fixture.info.url + path, { method, headers: { origin: fixture.info.url, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() };
    });
    const chat = (await tasks.completedTask(bot.id, "Planning")).threadId as string;
    writeFileSync(planPath, JSON.stringify({ [bot.id]: { reply: "Fresh chat report", byThread: { [chat]: {
      steps: [{ tool: "create_trigger", arguments: { when: "schedule",
        name: "Chat report", instructions: "Report the fixture state; no external services.",
        schedule: { type: "cron", expression: "0 9 1 * *", timeZone: "UTC" },
      } }], reply: "The routine is scheduled.",
    } } } }));
    await api("PATCH", `/api/bots/${bot.id}/tasks/${chat}`, { approvalMode: "full", acknowledgeLocalAuto: true });
    await cli("send", "--bot", bot.id, "--task", chat, "--text", "Schedule a monthly report of the fixture state.");
    await cli("wait", "--bot", bot.id, "--task", chat, "--timeout", "20");
    const card = (await messages(chat)).findLast((message) => message.card?.routineRequest)?.card;
    expect(card).toMatchObject({ answered: "allow", autoApplied: true });
    const routineId = card.routineRequest.resultId as string;
    const definition = (await api("GET", "/api/routines")).routines.find((routine: any) => routine.id === routineId);
    expect(definition.sourceThreadId).toBe(chat);

    const { run } = await api("POST", `/api/routines/${routineId}/run`, undefined, 201);
    expect(run.resultsThreadId).toBe(first);
    await expect.poll(async () => (await api("GET", "/api/routines")).runs.find((candidate: any) => candidate.id === run.id)?.status, { timeout: 20_000 }).toBe("completed");
    const finished = (await api("GET", "/api/routines")).runs.find((candidate: any) => candidate.id === run.id);
    // The chat that made it keeps its one trigger card, and the run's reply lands in the main thread as the bot's own line.
    expect((await messages(first)).some((message) => message.routineRun?.runId === run.id)).toBe(false);
    await expect.poll(async () => (await messages(first)).filter((message) => message.automation?.runId === run.id).map((message) => message.text), { timeout: 15_000 })
      .toEqual(["Fresh chat report"]);
    expect((await messages(chat)).filter((message) => message.card?.routineRequest?.resultId === routineId)).toHaveLength(1);
    expect((await messages(chat)).some((message) => message.kind === "routine.run" || message.automation)).toBe(false);
    const saved = (await api("GET", "/api/bots")).bots.find((candidate: any) => candidate.id === bot.id);
    expect(saved.tasks.filter((candidate: any) => !candidate.routineRunId).map((candidate: any) => candidate.threadId).sort())
      .toEqual([first, chat].sort());
    expect(saved.mainThreadId).toBe(first);
    expect(saved.tasks.find((candidate: any) => candidate.threadId === finished.threadId)).toMatchObject({ routineRunId: run.id });
    evidence.push({ run: finished, bot: saved, main: await messages(first) });
  } finally {
    const evidencePath = `${fixture.info.logPath}.chat-results.json`;
    writeFileSync(evidencePath, JSON.stringify(evidence, null, 2));
    console.info(JSON.stringify({ logPath: fixture.info.logPath, evidencePath }));
    await fixture.close();
  }
}, 90_000);

async function resultsFixture() {
  const fixture = await launchRestartableServer({ scripted: true });
  const { dataDir, url } = fixture;
  const api = async (method: string, path: string, body?: unknown, status = 200) => {
    const response = await fetch(`${url}${path}`, {
      method, headers: { "content-type": "application/json", origin: url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBe(status);
    return value;
  };
  const control = (...args: string[]) => runControlAiBot([...args, "--url", url]) as Promise<any>;
  const messages = async (id: string) => (await api("GET", `/api/threads/${id}/messages?limit=100`)).messages as any[];
  const savedBot = async (id: string) => (await api("GET", "/api/bots")).bots.find((candidate: any) => candidate.id === id);
  const destination = async (id: string) => (await api("GET", "/api/routines")).routines.find((candidate: any) => candidate.id === id).resultsThreadId;
  const routine = async (botId: string) => (await api("POST", "/api/routines", {
    name: "Morning report", prompt: "Report this run's state.", botId, enabled: false,
    schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
  }, 201)).routine.id as string;
  const report = async (id: string) => {
    const { run } = await api("POST", `/api/routines/${id}/run`, undefined, 201);
    await expect.poll(async () => (await api("GET", "/api/routines")).runs.find((candidate: any) => candidate.id === run.id)?.status,
      { timeout: 20_000 }).toBe("completed");
    return run.resultsThreadId as string;
  };
  const restart = async (edit?: (file: any) => void, stopped?: (dataDir: string) => void) => {
    await fixture.stop();
    const path = join(dataDir, "routines.json");
    if (edit) {
      const file = JSON.parse(readFileSync(path, "utf8"));
      edit(file);
      writeFileSync(path, JSON.stringify(file));
    }
    stopped?.(dataDir);
    await fixture.start();
  };
  const addHistoricalChat = (dataDir: string, botId: string, id: string, title: string) => {
    const { bots } = readRegistry(dataDir);
    const bot = bots.find(entry => entry.id === botId);
    const first = bot.tasks.find((entry: any) => entry.threadId === bot.threadId);
    bot.tasks.push({ ...first, threadId: id, title, createdAt: first.createdAt + 1 });
    writeRegistry(dataDir, { bots });
  };
  return { api, control, messages, savedBot, destination, routine, report, restart, addHistoricalChat, close: fixture.close };
}

it("reports into the bot's main thread, its first conversation, even when the person tries to send to or select a historical chat", async () => {
  const f = await resultsFixture();
  try {
    const { bot } = await f.control("new-bot", "--name", "Hidden threads");
    const oldest = bot.activeTaskId as string;
    const live = randomUUID();
    const routine = await f.routine(bot.id);
    await f.restart(undefined, dataDir => f.addHistoricalChat(dataDir, bot.id, live, "Later chat"));
    expect(await f.report(routine)).toBe(oldest);
    await f.api("POST", `/api/bots/${bot.id}/messages`, { threadId: live, text: "Good morning." }, 409);
    await f.api("POST", `/api/bots/${bot.id}/tasks/${live}?messages=0`, undefined, 409);
    expect(await f.report(routine)).toBe(oldest);
    expect((await f.messages(oldest)).filter((message) => message.automation)).toHaveLength(2);
    expect((await f.messages(live)).some((message) => message.automation)).toBe(false);
    const saved = await f.savedBot(bot.id);
    expect(saved.threadId).toBe(oldest);
    expect(saved.mainThreadId).toBe(oldest);
    expect(await f.destination(routine)).toBeUndefined();
  } finally {
    await f.close();
  }
}, 90_000);

it("after the upgrade, still reports into and opens the bot's first conversation, whichever one the person last wrote in before it", async () => {
  const f = await resultsFixture();
  try {
    const { bot } = await f.control("new-bot", "--name", "Upgraded");
    const oldest = bot.activeTaskId as string;
    const theirs = randomUUID();
    const routine = await f.routine(bot.id);
    await f.restart((file) => {
      delete file.frozenResultsCleared;
      file.routines.find((candidate: any) => candidate.id === routine).resultsThreadId = oldest;
    }, (dataDir) => {
      f.addHistoricalChat(dataDir, bot.id, theirs, "Their chat");
      const { bots } = readRegistry(dataDir);
      const saved = bots.find(entry => entry.id === bot.id);
      saved.threadId = theirs;
      delete saved.mainThreadChoice;
      for (const each of saved.tasks) delete each.askedAt;
      writeRegistry(dataDir, { bots });
      rmSync(join(dataDir, "asked-at-filled"), { force: true });
    });
    const saved = await f.savedBot(bot.id);
    expect(saved.threadId).toBe(oldest);
    expect(saved.mainThreadId).toBe(oldest);
    expect(await f.report(routine)).toBe(oldest);
  } finally {
    await f.close();
  }
}, 90_000);

it("clears the oldest thread v0.1.98 to v0.1.107 saved as a routine's destination, once, also one archived since", async () => {
  const f = await resultsFixture();
  try {
    const { bot } = await f.control("new-bot", "--name", "Frozen destination");
    const oldest = bot.activeTaskId as string;
    const later = randomUUID();
    const routine = await f.routine(bot.id);
    const { bot: tidied } = await f.control("new-bot", "--name", "Archived destination");
    const archived = tidied.activeTaskId as string;
    const kept = randomUUID();
    const tidiedRoutine = await f.routine(tidied.id);
    await f.api("PATCH", `/api/bots/${tidied.id}/tasks/${archived}`, { archivedAt: Date.now() }, 409);
    await f.restart((file) => {
      delete file.frozenResultsCleared;
      file.routines.find((candidate: any) => candidate.id === routine).resultsThreadId = oldest;
      file.routines.find((candidate: any) => candidate.id === tidiedRoutine).resultsThreadId = archived;
    }, dataDir => {
      f.addHistoricalChat(dataDir, bot.id, later, "Later chat");
      f.addHistoricalChat(dataDir, tidied.id, kept, "Kept chat");
      const { bots } = readRegistry(dataDir);
      const stored = bots.find(entry => entry.id === tidied.id);
      stored.mainThreadChoice = kept;
      stored.tasks.find((entry: any) => entry.threadId === archived).archivedAt = Date.now();
      writeRegistry(dataDir, { bots });
    });
    expect(await f.destination(routine)).toBeUndefined();
    expect((await f.savedBot(bot.id)).tasks.find((task: any) => task.threadId === later).archivedAt).toEqual(expect.any(Number));
    expect(await f.report(routine)).toBe(oldest);
    expect(await f.destination(tidiedRoutine)).toBeUndefined();
    expect(await f.report(tidiedRoutine)).toBe(kept);
    expect((await f.api("PATCH", `/api/routines/${routine}`, { resultsThreadId: oldest })).routine.resultsThreadId).toBe(oldest);
    await f.restart();
    expect(await f.destination(routine)).toBe(oldest);
    expect(await f.report(routine)).toBe(oldest);
  } finally {
    await f.close();
  }
}, 90_000);
