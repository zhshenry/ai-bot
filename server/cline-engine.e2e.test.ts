import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer } from "../scripts/control-ai-bot.ts";
import { localFixtureClient } from "./testing/local-api.ts";

it("shows the Chief its chat models, keeps Cline out of the picker, and runs a Pi specialist", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true }, ["cline"]);
  const { url, dataDir } = fixture.info;
  const { request, turn } = localFixtureClient(url);
  try {
    const chief = (await request("POST", "/api/bots", { name: "Fixture Chief" }, 201)).bot;
    await request("PATCH", `/api/bots/${chief.id}`, { chiefOfStaff: true });
    const specialist = (await request("POST", "/api/bots", { name: "Specialist" }, 201)).bot;
    const instances = (await request("GET", "/api/instances")).instances;
    expect(instances.find((entry: any) => entry.instanceId === "cline")).toMatchObject({ driverKind: "clineAgent" });
    await request("PATCH", `/api/bots/${specialist.id}`, { modelSelection: { instanceId: "cline", model: "cline-default" }, requireAvailableModel: true }, 400);
    const plan = join(dataDir, "room-plan.json");
    writeFileSync(plan, JSON.stringify({
      [chief.id]: { steps: [{ tool: "list_models", arguments: {} }], reply: "Catalog checked." },
      [specialist.id]: { reply: "Specialist ready." },
    }));
    await turn(chief, "List the chat models I can use.");
    const receipt = JSON.parse(readFileSync(plan + ".evidence.jsonl", "utf8").trim().split("\n").at(-1)!);
    expect(receipt.tools.some((name: string) => name.endsWith("list_team_setup"))).toBe(false);
    expect(receipt.evidence[0].event.ok).toBe(true);
    expect(receipt.evidence[0].event.output).toContain("fixture-model");
    expect(receipt.evidence[0].event.output).not.toContain("cline-default");
    await turn(specialist, "Introduce yourself.");
    const saved = (await request("GET", `/api/threads/${specialist.threadId}/messages`)).messages;
    expect(saved).toContainEqual(expect.objectContaining({ role: "bot", text: "Specialist ready." }));
  } finally { await fixture.close(); }
}, 90_000);
