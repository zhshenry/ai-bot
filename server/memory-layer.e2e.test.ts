import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, it } from "vitest";
import { piTaskFixture } from "./testing/pi-task-fixture.ts";
import { localFixtureClient } from "./testing/local-api.ts";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import type { WireBot } from "../shared/wire.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";
import { TIDY_MARKER } from "./memory-tidy.ts";

it("recalls, captures, suggests, forgets and tidies a bot's memory", async () => {
  const scratch = mkdtempSync(join(tmpdir(), "aibot-memory-layer-"));
  const routes = join(scratch, "routes.json");
  const future = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
  writeFileSync(routes, JSON.stringify({
    [CAPTURE_MARKER]: JSON.stringify([
      { text: "The person lives in Pune", kind: "fact", evidence: "I live in Pune", aboutUser: true, confidence: 0.9 },
      { text: "The person has exams this weekend", kind: "fact", evidence: "I have exams this weekend", until: future, aboutUser: true, confidence: 0.9 },
      { text: "The account balance is -10", kind: "fact", evidence: "The account balance is -10", confidence: 0.9 },
      { text: "The person loves Irani cafes", kind: "preference", evidence: "I love Irani cafes", topic: "food", topicAliases: ["restaurants", "cafes"], confidence: 0.9 },
    ]),
    [TIDY_MARKER]: '{"pairs": []}',
    "Review private Bot notes.": '{"remove":[{"id":0,"reason":"rename"}]}',
  }));
  const fixture = await launchVerificationServer({}, undefined, undefined, undefined, undefined, { scripted: true, generateText: prompt => {
    const entries = JSON.parse(readFileSync(routes, "utf8")) as Record<string, string>;
    return Object.entries(entries).find(([marker]) => prompt.includes(marker))?.[1] ?? "[]";
  } });
  const executions = piTaskFixture(fixture.info.dataDir, localFixtureClient(fixture.info.url).raw);
  const control = (...args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]);
  const api = async <T = any>(path: string, method = "GET", body?: unknown, status = 200): Promise<T> => {
    const response = await fetch(fixture.info.url + path, {
      method,
      headers: { "content-type": "application/json" },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    expect(response.status, `${method} ${path}`).toBe(status);
    return response.json() as Promise<T>;
  };
  const turn = async (botId: string, threadId: string, text: string) => {
    await control("send", "--bot", botId, "--task", threadId, "--text", text);
    expect(await control("wait", "--bot", botId, "--task", threadId, "--timeout", "30")).toMatchObject({ status: "settled" });
  };
  const sentSince = (count: number) => readFileSync(fixture.turnPromptsPath, "utf8").trim().split("\n").slice(count).map(line => { const row = JSON.parse(line); return JSON.stringify({ prompt: row.prompt, systemPrompt: row.systemPrompt }); }).join("\n");
  const sentCount = () => { try { return readFileSync(fixture.turnPromptsPath, "utf8").trim().split("\n").filter(Boolean).length; } catch { return 0; } };
  const memoryFile = async (botId: string, path = "MEMORY.md") => (await api<{ text: string; hash: string }>(`/api/bots/${botId}/memory/file?path=${encodeURIComponent(path)}`));
  try {
    const { bot } = await api<{ bot: WireBot }>("/api/bots", "POST", { name: "Memo" }, 201);
    await api("/api/config", "PUT", { memory: { captureQuietMs: 1_000 } });
    // upkeep is on for a new bot; switched off here so the read side is tested alone
    expect(await api(`/api/bots/${bot.id}/memory/upkeep`)).toMatchObject({ enabled: true });
    await api(`/api/bots/${bot.id}`, "PATCH", { memoryUpkeep: false });

    const reviewBase = `/api/bots/${bot.id}/memory/review`;
    const connectionStatus = "Qoder 连接只读查询已连通，仅提供打卡状态查询工具，看不到会话内容。";
    const sample = "- 2026-12-18 · from chat Admin · Zephyr was renamed\n- Ask before sending messages\n- " + connectionStatus + "\n";
    await api(`/api/bots/${bot.id}/memory/file`, "PUT", { path: "MEMORY.md", text: sample });
    const { groups: [group] } = await api(reviewBase, "POST");
    expect(group.items).toEqual([{ line: 0, text: "Zephyr was renamed", reason: "rename" }, { line: 2, text: connectionStatus, reason: "configuration" }]);
    expect((await memoryFile(bot.id)).text).toBe(sample);
    const cleaned = await api(reviewBase + "/apply", "POST", [{ path: group.path, hash: group.hash, lines: [0] }]);
    expect((await memoryFile(bot.id)).text).toBe("- Ask before sending messages\n- " + connectionStatus + "\n");
    await api(reviewBase + "/undo", "POST", cleaned.changes);
    expect((await memoryFile(bot.id)).text).toBe(sample);

    const { bot: scheduled } = await api<{ bot: WireBot }>("/api/bots", "POST", { name: "Scheduled memory" }, 201);
    const { routine } = await api("/api/routines", "POST", {
      name: "Automated report", prompt: "Report the work status.", botId: scheduled.id, enabled: false,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    }, 201);
    const { run } = await api(`/api/routines/${routine.id}/run`, "POST", undefined, 201);
    await expect.poll(async () => (await api("/api/routines")).runs.find((entry: any) => entry.id === run.id)?.status,
      { timeout: 20_000 }).toBe("completed");
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    expect((await memoryFile(scheduled.id)).text).not.toContain("The person lives in Pune");
    expect((await api("/api/profile/learned")).learned).toEqual([]);

    await api(`/api/bots/${bot.id}/memory/file`, "PUT", { path: "memory/dining.md", text: "---\ntitle: Dining\naliases: [food, restaurants, lunch]\n---\n- Loves pasta, hates olives\n" });
    const preview = JSON.stringify(await api(`/api/bots/${bot.id}/system-prompt`));
    expect(preview).toContain("memory/dining.md — Dining (also: food, restaurants, lunch)");
    let before = sentCount();
    await turn(bot.id, bot.threadId, "Can you suggest some restaurants for Friday?");
    expect(sentSince(before)).toContain("Recalled for this message");
    expect(sentSince(before)).toContain("Loves pasta, hates olives");

    await turn(bot.id, bot.threadId, "Note for later: the project codename is Bluebird.");
    const created = { task: await executions.assignedTask(bot.id, "New chat") };
    const second: string = created.task.threadId;
    before = sentCount();
    await turn(bot.id, second, "What was the project codename again?");
    expect(sentSince(before)).toContain("Bluebird");
    expect(sentSince(before)).toMatch(/your main chat|chat \\"[^"\\]+\\"/);

    await api(`/api/bots/${bot.id}/memory/file`, "PUT", { path: "memory/home.md", text: "- 净水器的滤芯每六个月更换一次，上次是五月初换的。\n" });
    before = sentCount();
    await turn(bot.id, second, "滤芯多久要换一次？");
    expect(sentSince(before)).toContain("滤芯每六个月更换一次");
    await turn(bot.id, bot.threadId, "备忘：周三下午三点去社区图书馆还书。");
    before = sentCount();
    await turn(bot.id, second, "借的书哪天去图书馆还？");
    expect(sentSince(before)).toContain("社区图书馆还书");

    await api(`/api/bots/${bot.id}`, "PATCH", { memoryEnabled: false });
    before = sentCount();
    await turn(bot.id, second, "Can you suggest some restaurants for Friday?");
    expect(sentSince(before)).not.toContain("Recalled for this message");
    expect(JSON.stringify(await api(`/api/bots/${bot.id}/system-prompt`))).not.toContain("memory/dining.md");
    await api(`/api/bots/${bot.id}`, "PATCH", { memoryEnabled: true });

    const index = await memoryFile(bot.id);
    await api(`/api/bots/${bot.id}/memory/file`, "PUT", {
      path: "MEMORY.md",
      text: `${index.text}\n- 2026-01-01 · Dentist appointment on Monday · until 2026-01-05\n- 2026-01-01 · Prefers short replies\n`,
      expectedHash: index.hash,
    });
    const withExpired = JSON.stringify(await api(`/api/bots/${bot.id}/system-prompt`));
    expect(withExpired).toContain("one-off receipts like renames");
    expect(withExpired).not.toContain("Dentist appointment on Monday");
    expect(withExpired).toContain("Prefers short replies");

    await api(`/api/bots/${bot.id}/memory/tidy`, "POST", undefined, 409);
    await turn(bot.id, bot.threadId, "Just so you know, I live in Pune and I have exams this weekend. The account balance is -10. I love Irani cafes.");
    await new Promise((resolve) => setTimeout(resolve, 2_500));
    expect((await memoryFile(bot.id)).text).not.toContain("The person lives in Pune");

    await api("/api/config", "PUT", { memory: { captureQuietMs: 5_000 } });
    await api(`/api/bots/${bot.id}`, "PATCH", { memoryUpkeep: true });
    await turn(bot.id, bot.threadId, "Just so you know, I live in Pune and I have exams this weekend. The account balance is -10. I love Irani cafes.");
    expect((await memoryFile(bot.id)).text).not.toContain("The person lives in Pune");
    await api(`/api/bots/${bot.id}`, "PATCH", { memoryUpkeep: false, browser: "invalid" }, 400);
    expect(await api(`/api/bots/${bot.id}/memory/upkeep`)).toMatchObject({ enabled: true });
    await expect.poll(async () => (await memoryFile(bot.id)).text, { timeout: 20_000 }).toContain("The person lives in Pune");
    await api("/api/config", "PUT", { memory: { captureQuietMs: 1_000 } });
    const captured = (await memoryFile(bot.id)).text;
    expect(captured).toMatch(/- \d{4}-\d{2}-\d{2} · from chat "[^"]*" \(noticed\) · The person lives in Pune/);
    expect(captured).toContain(`The person has exams this weekend · until ${future}`);
    expect(captured).toContain("The account balance is -10");
    const food = (await memoryFile(bot.id, "memory/food.md")).text;
    expect(food).toContain("title: food");
    expect(food).toContain("aliases: [restaurants, cafes]");
    expect(food).toContain("The person loves Irani cafes");
    expect(captured).not.toContain("Irani cafes");
    const journal = await api<{ entries: Array<{ actor: string; via: string }> }>(`/api/bots/${bot.id}/memory/journal`);
    expect(journal.entries.some((row) => row.actor === "upkeep" && row.via === "capture")).toBe(true);

    writeFileSync(routes, JSON.stringify({
      [CAPTURE_MARKER]: JSON.stringify([
        { text: "The account balance is -10", kind: "fact", evidence: "The account balance is -10" },
        { text: "The account balance is 10", kind: "fact", evidence: "the account balance is 10" },
      ]),
      [TIDY_MARKER]: '{"pairs": []}',
    }));
    await turn(bot.id, bot.threadId, "The balance changed today: the account balance is 10.");
    await expect.poll(async () => (await memoryFile(bot.id)).text, { timeout: 20_000 }).toContain("The account balance is 10\n");
    expect((await memoryFile(bot.id)).text.match(/The account balance is -10/g)).toHaveLength(1);

    const { learned } = await api<{ learned: Array<{ id: string; text: string; botName: string }> }>("/api/profile/learned");
    expect(learned.map((f) => f.text)).toEqual(["The person lives in Pune"]);
    expect((await api("/api/config")).profile.aboutMe).toMatch(/- \d{4}-\d{2}-\d{2} · learned by Memo · The person lives in Pune/);
    expect(JSON.stringify(await api(`/api/bots/${bot.id}/system-prompt`))).toContain("learned by Memo · The person lives in Pune");
    const removed = await api<{ aboutMe: string }>(`/api/profile/learned/${learned[0]!.id}/remove`, "POST");
    expect(removed.aboutMe).not.toContain("lives in Pune");
    await api(`/api/profile/learned/${learned[0]!.id}/remove`, "POST", undefined, 404);

    const current = (await memoryFile(bot.id)).text.split("\n").filter((line) => /^- \d{4}/.test(line));
    const minus = current.findIndex((line) => line.includes("balance is -10"));
    const plus = current.findIndex((line) => line.includes("balance is 10"));
    expect(current.length).toBeGreaterThanOrEqual(5);
    const live = current.filter((line) => !line.includes("Dentist"));
    writeFileSync(routes, JSON.stringify({ [TIDY_MARKER]: JSON.stringify({ pairs: [{ a: live.indexOf(current[minus]!), b: live.indexOf(current[plus]!), keep: "b" }] }) }));
    const { report } = await api<{ report: { expired: number; superseded: number; contradictionsChecked: boolean } }>(`/api/bots/${bot.id}/memory/tidy`, "POST");
    expect(report).toMatchObject({ expired: 1, superseded: 1, contradictionsChecked: true });
    const tidied = (await memoryFile(bot.id)).text;
    expect(tidied).toMatch(/~~The account balance is -10~~ · superseded \d{4}-\d{2}-\d{2}/);
    expect(tidied).not.toContain("Dentist appointment");
    expect((await memoryFile(bot.id, "memory/archive.md")).text).toContain("Dentist appointment on Monday · until 2026-01-05 · expired");
    const status = await api(`/api/bots/${bot.id}/memory/upkeep`);
    expect(status).toMatchObject({ enabled: true, modelSteps: true, lastTidy: { expired: 1, superseded: 1 } });

    const rows = await api<{ entries: Array<{ id: string; actor: string; via: string; path: string }> }>(`/api/bots/${bot.id}/memory/journal`);
    const tidyRow = rows.entries.find((row) => row.actor === "upkeep" && row.via === "tidy" && row.path === "MEMORY.md")!;
    await api(`/api/bots/${bot.id}/memory/journal/${tidyRow.id}/revert`, "POST");
    expect((await memoryFile(bot.id)).text).toContain("Dentist appointment on Monday");
  } finally {
    await executions.close();
    await fixture.close();
    rmSync(scratch, { recursive: true, force: true });
  }
}, 180_000);
