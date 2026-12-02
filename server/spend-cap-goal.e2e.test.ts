import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import type { WireBot, WireGroup } from "../shared/wire.ts";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";

it.each(["solo", "group"] as const)("ends a %s goal at the local workspace cap without retrying or starting the next step", async kind => {
  const fixture = await launchVerificationServer(undefined, undefined, undefined, undefined, undefined, { scripted: true });
  const api = async <T = unknown>(path: string, method = "GET", body?: unknown) => {
    const response = await fetch(fixture.info.url + path, {
      method, headers: { "content-type": "application/json", origin: fixture.info.url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json();
    expect(response.ok, `${method} ${path}: ${JSON.stringify(result)}`).toBe(true);
    return result as T;
  };
  try {
    const { bot } = await api<{ bot: WireBot }>("/api/bots", "POST", { name: "Lead" });
    let path = `/api/bots/${bot.id}/messages`, threadId = bot.threadId, next = bot.name;
    if (kind === "group") {
      const { bot: worker } = await api<{ bot: WireBot }>("/api/bots", "POST", { name: "Worker" });
      const { group } = await api<{ group: WireGroup }>("/api/groups", "POST", { name: "Capped goal room", memberIds: [bot.id, worker.id],
        setup: { bulletin: "", defaultResponder: { kind: "member", botId: bot.id } } });
      path = `/api/groups/${group.id}/messages`;
      threadId = group.threadId;
      next = worker.name;
    }
    await api("/api/usage/caps", "PUT", { stops: "everything", server: { dailyTokens: 1 } });
    const decision = { status: "continue", next, instruction: "Finish the next step", detail: "Plan ready" };
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({
      [bot.id]: { reply: `Plan ready.\n<aibot-goal>${JSON.stringify(decision)}</aibot-goal>` },
    }));
    const messages = async (): Promise<any[]> => (await api<{ messages: any[] }>(`/api/threads/${threadId}/messages?limit=100`)).messages;
    await api(path, "POST", { text: "Finish the plan", mode: "goal", threadId });
    await expect.poll(async () => (await messages()).find(message => message.kind === "goal.run")?.goalRun.status,
      { timeout: 30_000 }).toBe("blocked");
    const page = await messages();
    const cap = /daily usage cap/i;
    const goal = page.find(message => message.kind === "goal.run").goalRun;
    expect(goal.detail).toMatch(cap);
    expect(goal.turnCount).toBe(1);
    expect(page.filter(message => message.role === "bot" && message.kind === "activity" && cap.test(message.tool?.name ?? ""))).toHaveLength(1);
    expect(page.some(message => /retrying once/i.test(message.tool?.name ?? ""))).toBe(false);
    const usage = await api<{ caps: { caps: unknown[] }; total: { turns: number } }>("/api/usage");
    expect(usage.caps.caps).toContainEqual(expect.objectContaining({ id: "server:day:tokens", reached: true }));
    expect(usage.total.turns).toBe(1);
  } finally { await fixture.close(); }
}, 90_000);
