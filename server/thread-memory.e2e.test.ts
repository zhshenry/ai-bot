import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { piInstructions } from "./testing/launch-note.ts";

it("retires conversation notes while keeping private memory, explicit sharing and historical recall", async () => {
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true });
  const planPath = join(fixture.info.dataDir, "room-plan.json");
  const evidence = () => existsSync(`${planPath}.evidence.jsonl`) ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];
  const api = async (path: string, method = "GET", body?: unknown, status = 200) => {
    const response = await fetch(fixture.info.url + path, { method, headers: { "content-type": "application/json", origin: fixture.info.url }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
    expect(response.status, `${method} ${path}`).toBe(status);
    return response.json() as Promise<any>;
  };
  const cli = (...args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]) as Promise<any>;
  const turn = async (bot: any, text: string, steps: Array<{ tool: string; arguments: Record<string, unknown> }> = []) => {
    const before = evidence().length;
    writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps, reply: "Recorded in the requested scope." } }));
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text);
    const settled = await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "30");
    expect(settled, JSON.stringify(settled)).toMatchObject({ status: "settled" });
    await expect.poll(() => evidence().length, { timeout: 20_000 }).toBe(before + 1);
    return evidence().at(-1);
  };
  try {
    const { bot: first } = await cli("new-bot", "--name", "Memory owner");
    const { bot: other } = await cli("new-bot", "--name", "Other Bot");
    const oldDir = join(fixture.info.dataDir, "workspaces", first.id, "memory", "threads");
    mkdirSync(oldDir, { recursive: true });
    writeFileSync(join(oldDir, `${first.activeTaskId}.md`), "LEGACY_THREAD_ONLY_SECRET");
    for (const method of ["GET", "PUT", "DELETE"]) await api(`/api/bots/${first.id}/memory/thread/${first.activeTaskId}`, method, method === "PUT" ? { text: "must refuse" } : undefined, 404);
    await api(`/api/bots/${first.id}/memory/file?path=memory/threads/${first.activeTaskId}.md`, "GET", undefined, 400);
    const privateTurn = await turn(first, "Remember: I prefer short replies.", [{ tool: "memory_update", arguments: { action: "append", text: "The person prefers short replies" } }]);
    expect(piInstructions(privateTurn)).not.toContain("LEGACY_THREAD_ONLY_SECRET");
    expect(piInstructions(privateTurn)).not.toContain("This conversation's notes");
    expect(piInstructions(privateTurn)).toContain("private to this Bot");
    expect(piInstructions(privateTurn)).not.toContain("Use prefer once");
    const privateDoc = await api(`/api/bots/${first.id}/memory/file?path=MEMORY.md`);
    expect(privateDoc.text).toContain("The person prefers short replies");
    const unrelated = await turn(other, "What do you remember?");
    expect(piInstructions(unrelated)).not.toContain("The person prefers short replies");
    const config = await api("/api/config");
    expect(config.profile?.aboutMe ?? "").not.toContain("short replies");
    await turn(first, "Let all Bots remember: replies should include the project code.", [{ tool: "propose_team_memory", arguments: { kind: "decision", name: "Project code in replies", detail: "All Bots should include the project code in replies.", key: "reply/project-code" } }]);
    const shared = await api("/api/account-memory");
    expect(JSON.stringify(shared)).toContain("Project code in replies");
    const cross = await turn(other, "Use the shared reply convention.");
    expect(piInstructions(cross)).toContain("Project code in replies");
    expect(piInstructions(cross)).not.toContain("The person prefers short replies");
    const recalled = await turn(first, "Search this account for my earlier short-reply request in this Bot.", [{ tool: "session_search", arguments: { query: "short replies", scope: "account", bot_id: first.id } }]);
    expect(JSON.stringify(recalled.evidence)).toContain("I prefer short replies");
  } finally {
    await fixture.close();
  }
}, 120_000);
