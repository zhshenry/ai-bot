import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect } from "vitest";
import type { PiBotPlan } from "../../scripts/testing/pi-fixture-plan.ts";
import { writeFileAtomic } from "../atomic.ts";

type Api = (method: string, path: string, body?: unknown) => Promise<{ status: number; body: any }>;
type Plan = PiBotPlan;
const INITIALIZE = "Initialize the isolated background execution fixture.";

export function piTaskFixture(dataDir: string, api: Api) {
  const planFile = join(dataDir, "room-plan.json");
  const plans: Record<string, Plan> = {};
  const routines = new Set<string>();
  const parents = new Set<string>();
  const initializationTurns = new Set<string>();
  const baselineMessages = new Map<string, Set<string>>();
  const rows = (name: string): any[] => {
    const path = join(dataDir, name);
    return existsSync(path) ? readFileSync(path, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
  };
  const setPlan = (botId: string, plan: Plan | undefined) => {
    if (plan) plans[botId] = plan; else delete plans[botId];
    writeFileAtomic(planFile, JSON.stringify(plans));
  };
  const traces = () => rows("pi-prompts.jsonl").filter(row => !initializationTurns.has(`${row.threadId}:${row.at}`));
  const messages = async (threadId: string) => {
    const result = await api("GET", `/api/threads/${threadId}/messages?limit=200`);
    expect(result.status).toBe(200);
    return (result.body.messages as any[]).filter(message => !baselineMessages.get(threadId)?.has(message.id));
  };
  return {
    setPlan,
    traces,
    toolResults: () => rows("pi-prompts.jsonl.tools.jsonl"),
    messages,
    async completedTask(botId: string, title: string, reply = "Background fixture ready.") {
      const saved = plans[botId];
      const bot = (await api("GET", "/api/bots?messages=0")).body.bots.find((entry: any) => entry.id === botId);
      setPlan(botId, { ...saved, byPrompt: [{ promptIncludes: INITIALIZE, plan: { reply } }, ...(saved?.byPrompt ?? [])] });
      try {
        const created = await api("POST", "/api/routines", { name: title, prompt: INITIALIZE, botId, runOn: "maus",
          enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } });
        expect(created.status, JSON.stringify(created.body)).toBe(201);
        const routineId = created.body.routine.id as string;
        routines.add(routineId);
        const started = await api("POST", `/api/routines/${routineId}/run`);
        expect(started.status).toBe(201);
        let run: any;
        await expect.poll(async () => {
          run = (await api("GET", "/api/routines")).body.runs.find((entry: any) => entry.id === started.body.run.id);
          return run?.status;
        }, { timeout: 15_000 }).toBe("completed");
        const task = await api("PATCH", `/api/bots/${botId}/tasks/${run.threadId}`, { title, approvalMode: bot.approvalMode ?? "full" });
        expect(task.status, JSON.stringify(task.body)).toBe(200);
        expect(task.body.task.threadId).not.toBe(bot.threadId);
        for (const row of rows("pi-prompts.jsonl")) if (row.threadId === run.threadId) initializationTurns.add(`${row.threadId}:${row.at}`);
        baselineMessages.set(run.threadId, new Set((await messages(run.threadId)).map(message => message.id)));
        return task.body.task;
      } finally { setPlan(botId, saved); }
    },
    async assignedTask(botId: string, title: string, cwd?: string) {
      const saved = plans[botId];
      const parent = await api("POST", "/api/bots", { name: `Fixture coordinator for ${title}` });
      expect(parent.status).toBe(201);
      const parentId = parent.body.bot.id as string;
      parents.add(parentId);
      if (cwd) expect((await api("PATCH", `/api/bots/${parentId}`, { cwd })).status).toBe(200);
      setPlan(botId, { ...saved, byPrompt: [{ promptIncludes: INITIALIZE, plan: { reply: "Background fixture ready." } }, ...(saved?.byPrompt ?? [])] });
      setPlan(parentId, { steps: [{ arguments: { bot_ids: [botId], message: INITIALIZE, thread: "standing", reply: "none" } }], reply: "Fixture assignment sent." });
      try {
        expect((await api("POST", `/api/bots/${parentId}/messages`, { text: "Prepare the isolated assignment." })).status).toBe(202);
        let task: any;
        await expect.poll(async () => {
          const bot = (await api("GET", "/api/bots?messages=0")).body.bots.find((row: any) => row.id === botId);
          task = bot.tasks.find((row: any) => row.openedBy?.botId === parentId);
          return task && !task.busy && (await messages(task.threadId)).some(row => row.text === "Background fixture ready." && row.turnTerminal);
        }, { timeout: 20_000 }).toBe(true);
        const patched = await api("PATCH", `/api/bots/${botId}/tasks/${task.threadId}`, { title });
        expect(patched.status).toBe(200);
        expect(task.threadId).not.toBe(parent.body.bot.threadId);
        for (const row of rows("pi-prompts.jsonl")) if (row.threadId === task.threadId || row.botId === parentId) initializationTurns.add(`${row.threadId}:${row.at}`);
        baselineMessages.set(task.threadId, new Set((await messages(task.threadId)).map(message => message.id)));
        return patched.body.task;
      } finally { setPlan(botId, saved);setPlan(parentId, undefined); }
    },
    async close() {
      for (const id of routines) {
        const result = await api("DELETE", `/api/routines/${id}`);
        expect([200, 404]).toContain(result.status);
      }
      routines.clear();
      for (const id of parents) expect([200, 404]).toContain((await api("DELETE", `/api/bots/${id}`)).status);
      parents.clear();
    },
  };
}
