import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlAiBot } from "../scripts/control-ai-bot.ts";
import { CAPTURE_MARKER } from "./memory-capture.ts";
import { TIDY_MARKER } from "./memory-tidy.ts";
import { REPLY_HABITS_PROMPT } from "./reply-habits.ts";

type Step = { tool: string; arguments: Record<string, unknown> };

it("remembers at once, learns only what the person said, forgets everywhere, and words a routine plainly", async () => {
  const learnerPrompts: string[] = [];
  const responses = {
    // What a careless learner proposes after the friction run's chats: two guesses and two things the person said.
    [CAPTURE_MARKER]: JSON.stringify([
      { text: "The person works at a 10-person startup", kind: "fact", evidence: "for a 10-person startup", aboutUser: true, confidence: 0.9 },
      { text: "The person is developing an AI agent app", kind: "fact", aboutUser: true, confidence: 0.9 },
      { text: "The person prefers short answers", kind: "preference", evidence: "I prefer short answers", aboutUser: true, noted: true, confidence: 0.9 },
      { text: "The person is in India (IST)", kind: "fact", evidence: "I'm in India (IST)", aboutUser: true, noted: true, confidence: 0.9 },
    ]),
    [TIDY_MARKER]: '{"pairs": []}',
  };
  const fixture = await launchVerificationServer({ TZ: "Asia/Kolkata" }, undefined, undefined, undefined, undefined, {
    scripted: true, generateText(prompt) {
      const route = Object.entries(responses).find(([marker]) => prompt.includes(marker));
      if (route) learnerPrompts.push(prompt);
      return route?.[1] ?? "Isolated conversation summary.";
    },
  });
  const planPath = join(fixture.info.dataDir, "room-plan.json");
  const evidence = () => existsSync(`${planPath}.evidence.jsonl`)
    ? readFileSync(`${planPath}.evidence.jsonl`, "utf8").trim().split("\n").filter(Boolean).map((line) => JSON.parse(line))
    : [];
  const api = async <T = any>(path: string, method = "GET", body?: unknown, status = 200): Promise<T> => {
    const response = await fetch(fixture.info.url + path, {
      method, headers: { "content-type": "application/json", origin: fixture.info.url },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    expect(response.status, `${method} ${path}`).toBe(status);
    return response.json() as Promise<T>;
  };
  const cli = (...args: string[]) => runControlAiBot([...args, "--url", fixture.info.url]) as Promise<any>;
  const turn = async (bot: { id: string; activeTaskId: string }, text: string, steps: Step[], reply: string) => {
    const before = evidence().length;
    writeFileSync(planPath, JSON.stringify({ [bot.id]: { steps, reply } }));
    await cli("send", "--bot", bot.id, "--task", bot.activeTaskId, "--text", text);
    if (steps.some(item => item.tool === "create_trigger")) {
      const path = "/api/threads/" + bot.activeTaskId;
      const pending = async () => (await api(path + "/messages")).messages.find((m: any) => m.card?.routineRequest && !m.card.answered)?.card;
      await expect.poll(pending, { timeout: 20000 }).toBeTruthy();
      await api(path + "/respond", "POST", { requestId: (await pending()).requestId, behavior: "allow" });
    }
    await expect.poll(() => evidence().length, { timeout: 20_000 }).toBe(before + 1);
    await cli("wait", "--bot", bot.id, "--task", bot.activeTaskId, "--timeout", "20");
    const row = evidence().at(-1);
    return { system: row.system as string, results: (row.evidence as Array<{ step?: Step; event: { output: string } }>).filter((entry) => entry.step).map((entry) => entry.event.output) };
  };
  const notes = async (botId: string) => (await api<{ text: string }>(`/api/bots/${botId}/memory/file?path=MEMORY.md`)).text;
  const aboutMe = async () => String((await api("/api/config")).profile?.aboutMe ?? "");
  const captured = async (botId: string) => (await api(`/api/bots/${botId}/memory/upkeep`)).lastCapture?.at ?? 0;
  try {
    await api("/api/config", "PUT", { memory: { captureQuietMs: 1_000 } });
    const { bot } = await cli("new-bot", "--name", "Memo");

    // Every bot is told how to talk: the preview and a real turn's prompt both carry it, with the memory habits.
    const preview = await api<{ sections: Array<{ id: string; text: string }> }>(`/api/bots/${bot.id}/system-prompt`);
    expect(preview.sections.find((section) => section.id === "reply-habits")?.text).toBe(REPLY_HABITS_PROMPT);

    // 1. Questions and tasks are not facts about the person.
    const asked = await turn(bot, "What are the 3 best AI meeting note-takers for a 10-person startup right now? Price and a one-line verdict each.", [],
      "For most 10-person teams, Fathom. Checked today on each vendor's site.");
    expect(asked.system).toContain(REPLY_HABITS_PROMPT);
    expect(asked.system).toContain("save verified stable facts now with append, one fact per call");
    expect(asked.system).toContain("it removes notes, topic notes and About me and prevents relearning");
    await expect.poll(() => captured(bot.id), { timeout: 20_000 }).toBeGreaterThan(0);
    await turn(bot, "Write a one-page launch plan for an open-source AI agent app, with a 7-day timeline.", [], "Goal: 1,000 stars in week one.");

    // 2. "Remember" is saved during the turn, where What it remembers reads, before any learner runs.
    const sinceRemember = await captured(bot.id);
    const remembered = await turn(bot, "Remember: I prefer short answers and I'm in India (IST).", [
      { tool: "memory_update", arguments: { action: "append", text: "The person prefers short answers" } },
      { tool: "memory_update", arguments: { action: "append", text: "The person is in India (IST)" } },
    ], "Got it: short answers, and times in India time.");
    expect(remembered.results.map((text) => text.slice(0, 15))).toEqual(["Memory updated.", "Memory updated."]);
    const saved = await notes(bot.id);
    expect(saved).toContain("· The person prefers short answers");
    expect(saved).toContain("· The person is in India (IST)");

    await expect.poll(aboutMe, { timeout: 20_000 }).toContain("learned by Memo · The person is in India (IST)");
    expect(await aboutMe()).not.toContain("short answers");
    expect(await notes(bot.id)).toContain("The person prefers short answers");
    await expect.poll(() => captured(bot.id), { timeout: 20_000 }).toBeGreaterThan(sinceRemember);
    for (const text of [await aboutMe(), await notes(bot.id)]) expect(text).not.toMatch(/startup|agent app/);
    expect(learnerPrompts.length).toBeGreaterThanOrEqual(2);

    // 4. "Forget" removes it from the notes and About me, and the bot is told in plain words.
    const forgot = await turn(bot, "That was a test. Please forget both of those (short answers and IST).", [
      { tool: "memory_update", arguments: { action: "forget", old_text: "short answers" } },
      { tool: "memory_update", arguments: { action: "forget", old_text: "IST" } },
    ], "Done: I've forgotten both.");
    expect(forgot.results[0]).toBe('Forgotten everywhere it was saved: "The person prefers short answers". Confirm to the person in one plain line what you forgot.');
    expect(forgot.results[1]).toContain('"The person is in India (IST)"');
    for (const text of forgot.results) expect(text).not.toMatch(/MEMORY\.md|memory\//);
    expect(await notes(bot.id)).not.toMatch(/short answers|\(IST\)/);
    expect(await aboutMe()).not.toMatch(/short answers|\(IST\)/);
    expect((await api("/api/profile/learned")).learned).toEqual([]);
    // What it remembers never shows a note with a date and no words.
    expect((await notes(bot.id)).split("\n").filter((line) => /^- \d{4}-\d{2}-\d{2} · from [^·]* · ?$/.test(line))).toEqual([]);

    // 5. Remember and forget in one breath: the learner reads both and still keeps nothing.
    await api("/api/config", "PUT", { memory: { captureQuietMs: 8_000 } });
    const { bot: second } = await cli("new-bot", "--name", "Memo Two");
    const sinceRace = await captured(second.id);
    await turn(second, "Remember: I prefer short answers and I'm in India (IST).", [
      { tool: "memory_update", arguments: { action: "append", text: "The person prefers short answers" } },
      { tool: "memory_update", arguments: { action: "append", text: "The person is in India (IST)" } },
    ], "Got it: short answers, and times in India time.");
    await turn(second, "Actually, forget both of those.", [
      { tool: "memory_update", arguments: { action: "forget", old_text: "short answers" } },
      { tool: "memory_update", arguments: { action: "forget", old_text: "India (IST)" } },
    ], "Done: I've forgotten both.");
    await expect.poll(() => captured(second.id), { timeout: 30_000 }).toBeGreaterThan(sinceRace);
    expect(learnerPrompts.some((prompt) => prompt.includes("Remember: I prefer short answers") && prompt.includes("Actually, forget both of those."))).toBe(true);
    expect(await notes(second.id)).not.toMatch(/short answers|\(IST\)/);
    expect(await aboutMe()).not.toMatch(/short answers|\(IST\)/);
    await api("/api/config", "PUT", { memory: { captureQuietMs: 1_000 } });

    // 6. A routine's confirmation names the time as people say it and the first run, never a zone id.
    const routine = await turn(bot, "Every weekday at 9am, send me a 5-bullet AI news brief.", [
      { tool: "create_trigger", arguments: { when: "schedule", name: "Weekday AI news brief", instructions: "Send five bullets of the biggest AI news, each with a source link.", schedule: { type: "weekly", time: "09:00", weekdays: ["monday", "tuesday", "wednesday", "thursday", "friday"] } } },
    ], "All set: weekdays at 9:00 AM India time, here in this chat.");
    expect(routine.results[0]).toContain("The person confirmed");
    expect(routine.results[0]).toContain("weekdays at 9:00 India time");
    expect(routine.results[0]).not.toMatch(/Asia\/(?:Calcutta|Kolkata)/);
    expect(routine.results[0]).toMatch(/saying the time zone as "India time", never as a zone id; where configured results will appear, or that this task runs silently; what each run covers; and that the first run is .+ at 9:00 AM India time\.$/);

    // 7. A tap-to-answer question does not hold the chat: typing something else is simply the next message.
    const asking = await turn(bot, "Book a table for 2 tonight at a good Italian place in Bangalore.", [
      { tool: "show_widget", arguments: { widget: { type: "Card", title: "What time works?", caption: "Or just type a time.", children: [{ type: "Row", children: ["7 PM", "8 PM", "9 PM"].map((label) => ({ type: "Button", label, onClickAction: { type: "time", payload: { time: label } } })) }] } } },
    ], "Here are three places with prices for two while you pick a time. Nothing gets booked until you pick a slot.");
    expect(asking.results[0]).toMatch(/^Shown as widget \S+\. Its answer arrives as the person's next message, even while you are still working; if they type something else instead, that is their answer\./);
    const typed = await turn(bot, "Around 8:30 works.", [], "Checking 8:30 at the first place now.");
    expect(typed.results).toEqual([]);
    const messages = (await api(`/api/threads/${bot.activeTaskId}/messages?limit=200`)).messages as Array<{ role: string; text?: string; widget?: { settled?: unknown } }>;
    expect(messages.some((message) => message.role === "bot" && message.text === "Checking 8:30 at the first place now.")).toBe(true);
    // The card stays answerable: a typed reply neither settled nor removed it.
    expect(messages.find((message) => message.widget)?.widget?.settled).toBeUndefined();
  } finally {
    await fixture.close();
  }
}, 240_000);
