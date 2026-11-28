import { describe, expect, it } from "vitest";

import { MAUS_COLORS } from "./mascot";
import { CLASSIC_ROLE_IDS, READY_BOT_CATEGORIES, READY_BOTS, checkerTemplate, matchesReadyBot, readyBot, readyBotCopy, readyBotTemplate } from "./ready-bots";
import { setLocale } from "./i18n";
import en from "@/locales/en.json";
import { MASCOT_BODY_IDS } from "../../shared/mascot-bodies";
import type { NewBotDefaults } from "../../shared/new-bot-defaults";

const defaults = (): NewBotDefaults => ({
  profile: {
    name: "Suggested", modelSelection: { instanceId: "claude", model: "opus" }, approvalMode: "ask",
    computer: "local", cwd: "/work/site", composio: true, color: "green",
  },
  memory: { "MEMORY.md": "- The person's own default note" },
  skills: [],
  routines: [{ name: "Mine", prompt: "Mine", schedule: { type: "daily", time: "07:00", weekdays: [1] }, enabled: true }],
});

describe("ready-made bots", () => {
  it("have unique ids, keep the six classic roles, and omit retired templates", () => {
    const ids = READY_BOTS.map((bot) => bot.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of CLASSIC_ROLE_IDS) expect(readyBot(id)).toBeDefined();
    for (const id of ["travel", "plant-care", "call-coach", "social", "editor"]) expect(readyBot(id)).toBeUndefined();
    expect(READY_BOT_CATEGORIES).not.toContain("sales");
  });

  it("each has a look the app can draw, a category, and something to try", () => {
    for (const bot of READY_BOTS) {
      expect(Object.keys(MAUS_COLORS)).toContain(bot.look.color);
      expect(MASCOT_BODY_IDS).toContain(bot.look.mascotBody);
      expect(READY_BOT_CATEGORIES).toContain(bot.category);
      expect(bot.tryAsking.length).toBeGreaterThanOrEqual(2);
      expect(bot.description.length).toBeLessThanOrEqual(120);
    }
  });

  it("fit the standing-instructions limit", () => {
    for (const bot of READY_BOTS) {
      expect(new TextEncoder().encode(bot.soul).length).toBeLessThan(24_000);
      expect(bot.soul.length).toBeGreaterThan(200);
    }
  });

  it("only ever bring paused routines and notes under the memory folder", () => {
    for (const bot of READY_BOTS) {
      for (const routine of bot.routines ?? []) expect(routine.enabled).toBe(false);
      for (const path of Object.keys(bot.notes ?? {})) expect(path).toMatch(/^(MEMORY\.md|memory\/[a-z0-9-]+\.md)$/);
    }
  });
});

describe("readyBotTemplate", () => {
  const humanizer = readyBot("humanizer")!;

  it("sets who the bot is and how it looks", () => {
    const { profile } = readyBotTemplate(defaults(), humanizer);
    expect(profile).toMatchObject({ name: "Echo", title: "Humanizer", soul: humanizer.soul, color: "pink", mascotBody: "blob" });
  });

  it("never changes the person's model, approval level, computer, folder or apps", () => {
    const { profile } = readyBotTemplate(defaults(), humanizer);
    expect(profile).toMatchObject({
      modelSelection: { instanceId: "claude", model: "opus" }, approvalMode: "ask", computer: "local", cwd: "/work/site", composio: true,
    });
  });

  it("adds notes beside the person's own and appends its routines paused", () => {
    const given = defaults();
    given.memory["memory/voice.md"] = "My existing voice notes";
    const template = readyBotTemplate(given, humanizer);
    expect(template.memory["MEMORY.md"]).toContain("The person's own default note");
    expect(template.memory["memory/voice.md"]).toContain("My existing voice notes");
    expect(template.memory["memory/voice.md"]).toContain("title: My writing voice");
    const inbox = readyBotTemplate(defaults(), readyBot("inbox")!);
    expect(inbox.routines.map((routine) => [routine.name, routine.enabled])).toEqual([["Mine", true], ["Morning inbox triage", false]]);
  });

  it("leaves the defaults it was given untouched", () => {
    const given = defaults();
    readyBotTemplate(given, humanizer);
    expect(given).toEqual(defaults());
  });
});

describe("matchesReadyBot", () => {
  it("finds a bot by name, title, description or category, ignoring case", () => {
    const echo = readyBot("humanizer")!;
    expect(["echo", "HUMANIZER", "read like you", "writing", ""].every((query) => matchesReadyBot(echo, query))).toBe(true);
    expect(matchesReadyBot(echo, "spreadsheet")).toBe(false);
  });
});

describe("readyBotCopy", () => {
  it("reads each bot's words from the catalog, and keeps a bot's own English when the catalog has none", () => {
    for (const bot of READY_BOTS) for (const field of ["title", "description", "try"]) expect(Object.hasOwn(en, `readyBots.bot.${bot.id}.${field}`), `${bot.id}.${field}`).toBe(true);
    const unlisted = { ...readyBot("humanizer")!, id: "not-in-the-catalog", title: "Its title", description: "Its words", tryAsking: ["Its ask"] };
    try {
      setLocale("zh");
      expect(readyBotCopy(unlisted)).toEqual({ title: "Its title", description: "Its words", tryAsking: "Its ask" });
      expect(readyBotCopy(readyBot("humanizer")!).title).not.toBe(readyBot("humanizer")!.title);
    } finally {
      setLocale("en");
    }
  });
});

describe("the checker", () => {
  const checker = readyBot("checker")!;

  it("has the checker compare with both the source and the request, report every kind of issue, and pass only with none", () => {
    for (const line of [
      "against the original request and the source",
      "you never hand work on to anyone",
      "Changed fact:", "Added detail:", "Unmet instruction:", "Regression:", "Unlisted change:",
      "\"pass\" when there are no issues, or \"issues: N\" otherwise",
      "Never pass with an issue open",
      "answer \"cannot check\", never pass",
      "only your last message reaches whoever asked",
    ]) expect(checker.soul).toContain(line);
  });

  it("starts the checker on another provider's AI only when the server found one, and keeps everything else", () => {
    const template = readyBotTemplate(defaults(), checker);
    const other = { instanceId: "codex", model: "codex-default" };
    expect(checkerTemplate(template, other).profile).toMatchObject({ name: "Vera", modelSelection: other, approvalMode: "ask", cwd: "/work/site" });
    for (const none of [null, undefined]) expect(checkerTemplate(template, none)).toBe(template);
    expect(template.profile.modelSelection).toEqual({ instanceId: "claude", model: "opus" });
  });
});
