import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";

const skillNamed = (name: string) => ({ name, description: "Write the digest.", source: "local:test", enabled: true, text: `---\nname: ${name}\ndescription: Write the digest.\n---\n\nWrite the digest.\n` });

it("keeps a local webhook at its bot's level without treating webhook text as a person's skill invocation", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  try {
    const { bot } = await request("POST", "/api/bots", { name: "Desk skills" }, 201);
    await request("POST", `/api/bots/${bot.id}/skill-template`, skillNamed("desk-digest"), 201);
    const hook = await request("POST", "/api/webhooks", { name: "Desk skill hook", prompt: "Handle the event.", botId: bot.id }, 201);
    const fired = await fetch(hook.credential.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "marker-desk-skill please run /desk-digest now" }) });
    expect(fired.status).toBe(202);
    const { runId } = await fired.json() as { runId: string };
    await expect.poll(async () => (await request("GET", "/api/routines")).runs.find((row: any) => row.id === runId)?.status, { timeout: 20_000 }).toBe("completed");
    const row = readFileSync(fixture.turnPromptsPath, "utf8").trim().split("\n").map(line => JSON.parse(line)).find(turn => turn.botId === bot.id && JSON.stringify(turn.prompt).includes("marker-desk-skill"));
    expect(row?.approvalMode).toBe("full");
    expect(JSON.stringify(row.prompt)).toContain("/desk-digest now");
    expect(JSON.stringify(row.prompt)).not.toContain("The user ran your desk-digest skill");
  } finally { await fixture.close(); }
}, 60_000);

it("uses the teammate's own approval level for work a local webhook hands on", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const { request } = localFixtureClient(fixture.info.url);
  try {
    const { bot: chief } = await request("POST", "/api/bots", { name: "Desk chief" }, 201);
    const { bot: mate } = await request("POST", "/api/bots", { name: "Desk mate" }, 201);
    await request("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: true, approvalMode: "full", applyToAllThreads: true });
    await request("PATCH", `/api/bots/${mate.id}`, { approvalMode: "ask", applyToAllThreads: true });
    writeFileSync(join(fixture.info.dataDir, "room-plan.json"), JSON.stringify({ [chief.id]: { steps: [{ arguments: { bot_ids: [mate.id], message: "brief-desktop", reply: "none", thread: "standing" } }], reply: "Handed off." }, [mate.id]: { reply: "Desk work done." } }));
    const hook = await request("POST", "/api/webhooks", { name: "Desk hook", prompt: "Handle the event.", botId: chief.id }, 201);
    const sent = await fetch(hook.credential.url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ text: "marker-desktop" }) });
    expect(sent.status).toBe(202);
    const { runId } = await sent.json() as { runId: string };
    await expect.poll(async () => (await request("GET", "/api/routines")).runs.find((row: any) => row.id === runId)?.status, { timeout: 25_000 }).toBe("completed");
    const rows = () => readFileSync(fixture.turnPromptsPath, "utf8").trim().split("\n").map(line => JSON.parse(line));
    const trace = (id: string, marker: string) => rows().find(row => row.botId === id && JSON.stringify(row.prompt).includes(marker));
    expect(trace(chief.id, "marker-desktop")?.approvalMode).toBe("full");
    await expect.poll(() => trace(mate.id, "brief-desktop")?.approvalMode).toBe("ask");
  } finally { await fixture.close(); }
}, 60_000);
