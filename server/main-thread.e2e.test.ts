import { randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { readRegistry, writeRegistry } from "./testing/registry.ts";
import { launchRestartableServer } from "./testing/restartable-server.ts";

async function launch() {
  const fixture = await launchVerificationServer(process.env, undefined, undefined, undefined, undefined, { scripted: true });
  const { url, dataDir } = fixture.info;
  const api = async (method: string, path: string, body?: unknown, status = 200) => {
    const response = await fetch(`${url}${path}`, {
      method, headers: { "content-type": "application/json", origin: url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const value = await response.json() as any;
    expect(response.status, `${method} ${path}: ${JSON.stringify(value)}`).toBe(status);
    return value;
  };
  const cli = (...args: string[]) => runControlAiBot([...args, "--url", url]) as Promise<any>;
  const wire = async (botId: string) => (await api("GET", "/api/bots")).bots.find((bot: any) => bot.id === botId);
  const tasks = async (botId: string) => (await wire(botId)).tasks as any[];
  const stamps = (botId: string) => Object.fromEntries((readRegistry(dataDir).bots as any[])
    .find((bot) => bot.id === botId).tasks.filter((task: any) => task.askedAt !== undefined).map((task: any) => [task.threadId, task.askedAt]));
  const thread = async (botId: string, title: string) => {
    await expect.poll(async () => (await tasks(botId)).some((task) => task.title === title), { timeout: 20_000 }).toBe(true);
    return (await tasks(botId)).find((task) => task.title === title);
  };
  const idle = (botId: string) => expect.poll(async () => (await tasks(botId)).some((task) => task.busy), { timeout: 20_000 }).toBe(false);
  const said = async (threadId: string) => ((await api("GET", `/api/threads/${threadId}/messages?limit=50`)).messages as any[])
    .map((message) => message.peerAsk ? `@${message.peerAsk.name}: ${message.text}` : message.relayed ? `relayed: ${message.text}` : message.text);
  const replied = async (botId: string, threadId: string, text: string) => {
    await expect.poll(() => said(threadId), { timeout: 20_000 }).toContain(text);
    await idle(botId);
  };
  const finished = async (find: (run: any) => boolean) => {
    await expect.poll(async () => (await api("GET", "/api/routines")).runs.find(find)?.status, { timeout: 20_000 }).toBe("completed");
    return (await api("GET", "/api/routines")).runs.find(find).threadId as string;
  };
  return { fixture, url, dataDir, api, cli, wire, tasks, stamps, thread, idle, said, replied, finished };
}

it("stamps askedAt where a person writes, never for a routine, a webhook, start_thread, a teammate's hand-off or a Slack relay", async () => {
  const { fixture, dataDir, api, cli, wire, stamps, tasks, idle, said, replied, finished } = await launch();
  try {
    // One turn at a time per bot, each step settling first, so every turn meets its own scripted entry.
    await api("PUT", "/api/config", { threads: { maxConcurrentPerBot: 1 } });
    const { bot } = await cli("new-bot", "--name", "Asker");
    const { bot: teammate } = await cli("new-bot", "--name", "Teammate");
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({
      [bot.id]: { turns: [
        { steps: [{ tool: "start_thread", unavailable: true, expectError: true, arguments: { title: "Side job", message: "Check the side job." } }], reply: "Continuing in this chat." },
        { reply: "Relayed line handled." },
        { reply: "Routine report." },
        { reply: "Webhook handled." },
        { reply: "Hand-off done." },
      ] },
      [teammate.id]: { turns: [
        { steps: [{ arguments: { bot_ids: [bot.id], message: "Take this over." } }], reply: "Handed it over.", resumeReply: "Received the result." },
      ] },
    }));
    const first = bot.activeTaskId as string;
    await cli("send", "--bot", bot.id, "--task", first, "--text", "Open a side job.");
    await replied(bot.id, first, "Continuing in this chat.");
    expect((await wire(bot.id)).tasks.map((task: any) => task.threadId)).toEqual([first]);
    const asked = stamps(bot.id);
    expect(asked).toEqual({ [first]: expect.any(Number) });


    const { task: relayed } = await api("POST", `/api/bots/${bot.id}/tasks`, { title: "Relayed message", approvalMode: "ask" });
    expect(relayed.threadId).toBe(first);
    await api("POST", `/api/bots/${bot.id}/messages/guarded`, {
      threadId: relayed.threadId, sendId: randomUUID(), text: "Sent from Slack.", expectedApprovalMode: (await wire(bot.id)).approvalMode,
      expectedActiveLeafId: (await api("GET", `/api/threads/${first}/messages?limit=1`)).activeLeafId,
    }, 202);
    await replied(bot.id, relayed.threadId, "Relayed line handled.");
    expect(await said(relayed.threadId)).toContain("relayed: Sent from Slack.");

    const { routine } = await api("POST", "/api/routines", {
      name: "Morning report", prompt: "Report this run's state.", botId: bot.id, enabled: false,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    }, 201);
    const { run } = await api("POST", `/api/routines/${routine.id}/run`, undefined, 201);
    const routineThread = await finished((candidate) => candidate.id === run.id);
    await replied(bot.id, routineThread, "Routine report.");
    expect(run.resultsThreadId).toBe(first);

    const hook = await api("POST", "/api/webhooks", { name: "Build", prompt: "Handle the build event.", botId: bot.id, runOn: "maus" }, 201);
    const delivered = await fetch(hook.credential.url, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(delivered.status).toBe(202);
    const webhookThread = await finished((candidate) => candidate.webhookId === hook.webhook.id);
    await replied(bot.id, webhookThread, "Webhook handled.");

    await cli("send", "--bot", teammate.id, "--task", teammate.activeTaskId, "--text", "Hand this to Asker.");
    await expect.poll(async () => (await tasks(bot.id)).some(task => task.openedBy?.botId === teammate.id), { timeout: 20_000 }).toBe(true);
    const handoff = (await tasks(bot.id)).find(task => task.openedBy?.botId === teammate.id);
    await replied(bot.id, handoff.threadId, "Hand-off done.");
    await idle(teammate.id);
    const handed = (await api("GET", `/api/threads/${handoff.threadId}/messages?limit=50`)).messages as any[];
    expect(handed.some((message) => message.from?.botId === teammate.id && message.roomRequest?.phase === "request" && String(message.text).includes("Take this over."))).toBe(true);
    expect(handed.filter((message) => message.role === "user")).toEqual([]);
    expect(handoff.openedBy).toMatchObject({ botId: teammate.id });

    expect(stamps(bot.id)).toEqual(asked);
    const after = await wire(bot.id);
    expect(after.mainThreadId).toBe(first);
    expect(JSON.stringify(after)).not.toContain("askedAt");
  } finally {
    await fixture.close();
  }
}, 120_000);

it("keeps main threads in place for teammate work, results and incidents without marking handled incidents unread", async () => {
  const { fixture, dataDir, api, cli, wire, tasks, stamps, thread, idle, said, replied, finished } = await launch();
  try {
    await api("PUT", "/api/config", { threads: { maxConcurrentPerBot: 1 } });
    const asker = (await cli("new-bot", "--name", "Asker", "--section", "Ops")).bot;
    const teammate = (await cli("new-bot", "--name", "Teammate", "--section", "Ops")).bot;
    const chief = (await cli("new-bot", "--name", "Chief", "--section", "Ops")).bot;
    await api("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: true });
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({
      [asker.id]: { script: [
        { key: "open", match: ["Remember the accounts."], reply: "Noted." },
        { key: "ask", match: ["Ask Teammate to check the books."], steps: [{ arguments: { bot_ids: [teammate.id], message: "BOOKS: check the books." } }], reply: "Asked Teammate." },
        { key: "review", match: ["Your downstream room requests have settled."], reply: "Side job done: the books balance." },
      ] },
      [teammate.id]: { script: [
        { key: "books", match: ["BOOKS: check the books."], reply: "The books balance." },
        { key: "crash", match: ["Reconcile the invoices."], error: "Isolated provider declined the reconciliation." },
      ] },
      [chief.id]: { script: [{ key: "incident", match: ["incident report"], reply: "Incident noted." }] },
    }));

    await cli("send", "--bot", asker.id, "--task", asker.activeTaskId, "--text", "Remember the accounts.");
    await replied(asker.id, asker.activeTaskId, "Noted.");
    const { routine } = await api("POST", "/api/routines", { name: "Side job", prompt: "Ask Teammate to check the books.", botId: asker.id,
      enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } }, 201);
    const { run } = await api("POST", `/api/routines/${routine.id}/run`, undefined, 201);
    const side = { threadId: await finished((candidate) => candidate.id === run.id) };
    await replied(asker.id, side.threadId, "Side job done: the books balance.");
    const work = (await tasks(teammate.id)).find((task) => task.openedBy?.kind === "work");
    expect(await said(work.threadId)).toContain("The books balance.");
    await idle(teammate.id);

    await cli("send", "--bot", teammate.id, "--task", teammate.activeTaskId, "--text", "Reconcile the invoices.");
    const incidents = await thread(chief.id, "Problems to look at");
    await replied(chief.id, incidents.threadId, "Incident noted.");

    expect(Object.keys(stamps(asker.id))).toEqual([asker.activeTaskId]);
    expect(Object.keys(stamps(teammate.id))).toEqual([teammate.activeTaskId]);
    expect(stamps(chief.id)).toEqual({});
    expect((await wire(asker.id)).mainThreadId).toBe(asker.activeTaskId);
    expect((await wire(teammate.id)).mainThreadId).toBe(teammate.activeTaskId);
    expect((await wire(chief.id)).mainThreadId).toBe(chief.activeTaskId);
    expect(run.resultsThreadId).toBe(asker.activeTaskId);
    expect((await said(run.resultsThreadId)).some(message => String(message).includes("books balance"))).toBe(true);
    expect((await tasks(chief.id)).find((task) => task.threadId === incidents.threadId).unread).toBe(false);
    expect((await wire(chief.id)).unread).toBe(false);
  } finally {
    await fixture.close();
  }
}, 120_000);

it("marks a job's review answer and a webhook post unread where they land", async () => {
  const { fixture, dataDir, api, cli, tasks, replied } = await launch();
  try {
    const asker = (await cli("new-bot", "--name", "Asker", "--section", "Ops")).bot;
    const teammate = (await cli("new-bot", "--name", "Teammate", "--section", "Ops")).bot;
    const gate = join(dataDir, "review.gate");
    writeFileSync(join(dataDir, "room-plan.json"), JSON.stringify({
      [asker.id]: { script: [
        { key: "ask", match: ["Ask Teammate to check the books."], steps: [{ arguments: { bot_ids: [teammate.id], message: "BOOKS: check the books." } }], reply: "Asked Teammate." },
        { key: "review", match: ["Your downstream room requests have settled."], gateFile: gate, reply: "Reviewed: the books balance." },
      ] },
      [teammate.id]: { script: [{ key: "books", match: ["BOOKS: check the books."], reply: "The books balance." }] },
    }));
    const unread = async (botId: string, threadId: string) => (await tasks(botId)).find((task) => task.threadId === threadId)?.unread;
    await cli("send", "--bot", asker.id, "--task", asker.activeTaskId, "--text", "Ask Teammate to check the books.");
    await expect.poll(async () => ((await api("GET", `/api/threads/${asker.activeTaskId}/messages?limit=50`)).messages as any[])
      .some((message) => message.tool?.name?.startsWith("Resumed with Teammate results")), { timeout: 20_000 }).toBe(true);
    await api("POST", `/api/bots/${asker.id}/read`, { threadId: asker.activeTaskId });
    expect(await unread(asker.id, asker.activeTaskId)).toBe(false);
    writeFileSync(gate, "open");
    await replied(asker.id, asker.activeTaskId, "Reviewed: the books balance.");
    expect(await unread(asker.id, asker.activeTaskId)).toBe(true);

    const hook = await api("POST", "/api/webhooks", { name: "Deploys", prompt: "", botId: asker.id, delivery: "post" }, 201);
    const delivered = await fetch(hook.credential.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "Deploy finished." }) });
    expect(delivered.ok).toBe(true);
    await expect.poll(async () => (await tasks(asker.id)).find((task) => task.title === "Updates")?.unread, { timeout: 20_000 }).toBe(true);
  } finally {
    await fixture.close();
  }
}, 120_000);

it.each(["explicit choice", "kept selection", "oldest conversation", "stale saved choice"] as const)(
  "migrates a previous install using its %s and preserves its other chat as readable history", async selection => {
    const server = await launchRestartableServer({ scripted: true });
    const call = async (method: string, path: string, body?: unknown) => {
      const response = await fetch(server.url + path, { method, headers: { origin: server.url, "content-type": "application/json" },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
      return { status: response.status, body: await response.json() as any };
    };
    try {
      const bot = (await runControlAiBot(["new-bot", "--name", "Keeper", "--url", server.url]) as any).bot;
      const later = bot.activeTaskId as string, oldest = randomUUID();
      writeFileSync(server.planPath, JSON.stringify({ [bot.id]: { reply: "Original history preserved." } }));
      const commands = (...args: string[]) => runControlAiBot([...args, "--url", server.url]) as Promise<any>;
      await commands("send", "--bot", bot.id, "--task", later, "--text", "Remember the original specification.");
      expect((await commands("wait", "--bot", bot.id, "--task", later, "--timeout", "30")).status).toBe("settled");
      const messages = async (id: string) => (await call("GET", `/api/threads/${id}/messages`)).body.messages as any[];
      const originals = await messages(later);
      expect(originals.some(m => m.text === "Original history preserved.")).toBe(true);
      await server.stop();
      const { bots } = readRegistry(server.dataDir);
      const record = bots.find(entry => entry.id === bot.id);
      const restored = record.tasks.find((entry: any) => entry.threadId === later);
      record.tasks.push({ threadId: oldest, title: "Older conversation", createdAt: restored.createdAt - 10_000, resumeCursors: {} });
      restored.askedAt = Date.now();
      record.threadId = later;
      delete record.mainThreadChoice; delete record.mainThreadKept;
      if (selection === "explicit choice") record.mainThreadChoice = later;
      if (selection === "kept selection") record.mainThreadKept = { id: later };
      if (selection === "stale saved choice") {
        record.mainThreadChoice = oldest;
        record.mainThreadKept = { id: later };
      }
      writeRegistry(server.dataDir, { bots });
      await server.start();
      const canonical = ["explicit choice", "kept selection"].includes(selection) ? later : oldest;
      const history = canonical === later ? oldest : later;
      for (let pass = 0; pass < 2; pass++) {
        const view = (await call("GET", "/api/bots")).body.bots.find((entry: any) => entry.id === bot.id);
        expect(view).toMatchObject({ mainThreadId: canonical, threadId: canonical });
        const oldTask = readRegistry(server.dataDir).bots.find(entry => entry.id === bot.id).tasks.find((entry: any) => entry.threadId === history);
        expect(oldTask.archivedAt).toEqual(expect.any(Number));
        expect((await messages(later)).map(m => m.id)).toEqual(originals.map(m => m.id));
        if (!pass) {
          expect(await call("POST", `/api/bots/${bot.id}/tasks`, { title: "Another chat" })).toMatchObject({ status: 200, body: { task: { threadId: canonical } } });
          expect(await call("POST", `/api/bots/${bot.id}/tasks/${history}`)).toMatchObject({ status: 409, body: { threadId: canonical } });
          expect(await call("POST", `/api/bots/${bot.id}/messages`, { threadId: history, text: "Write to archived work" })).toMatchObject({ status: 409, body: { threadId: canonical } });
          expect((await call("DELETE", `/api/bots/${bot.id}/tasks/${canonical}`)).status).toBe(409);
          expect((await call("PATCH", `/api/bots/${bot.id}/tasks/${canonical}`, { archivedAt: Date.now() })).status).toBe(409);
          expect((await call("GET", `/api/bots/${bot.id}/memory/thread/${canonical}`)).status).toBe(404);
          expect((await call("GET", `/api/bots/${bot.id}/memory/thread/${history}`)).status).toBe(404);
          await server.stop(); await server.start();
        }
      }
    } finally { await server.close(); }
  }, 120_000);
