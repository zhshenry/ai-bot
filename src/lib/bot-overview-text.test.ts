import { afterEach, describe, expect, it, vi } from "vitest";

import { overviewLineText, overviewRoutineText, recentChangeText } from "./bot-overview-text";
import { setLocale } from "./i18n";

afterEach(() => setLocale("en"));

describe("an overview routine line", () => {
  const at = new Date(2026, 9, 22, 18, 20).getTime();

  it("is worded from its data in the reader's language, with two-digit 24-hour times", () => {
    setLocale("zh");
    expect(overviewRoutineText({ name: "Paused Sunday", paused: true, schedule: { type: "interval", everyMinutes: 60 } as never })).toBe("已暂停：Paused Sunday。");
    expect(overviewRoutineText({ name: "Triage", schedule: { type: "interval", everyMinutes: 60 } as never, nextRunAt: at, lastRun: { status: "completed", at } }))
      .toBe("每小时：Triage。 下次运行 18:20。 上次运行于 18:20 完成。");
    expect(overviewRoutineText({ name: "Odd", schedule: { type: "cron", expression: "*/20 9-17 * * 1-5", timeZone: "UTC" } as never })).toMatch(/^.+：Odd。$/);
  });

  it("leaves English to the server, and a status this build does not know to the server's line", () => {
    expect(overviewRoutineText({ name: "Triage", schedule: { type: "interval", everyMinutes: 60 } as never })).toBeNull();
    setLocale("zh");
    expect(overviewRoutineText({ name: "Triage", schedule: { type: "interval", everyMinutes: 60 } as never, lastRun: { status: "paused-forever", at } })).toBeNull();
    expect(overviewRoutineText(undefined)).toBeNull();
  });
});

describe("the server's other overview lines", () => {
  const lines = [
    "Can use 2 connected apps: gmail, googlecalendar.",
    "Can use 1 connected app: gmail.",
    "Coordinates its department as Chief of Staff.",
    "May also coordinate these departments: General, Research.",
    "Connected apps could not be checked.",
    "Works in /Users/me/project.",
    "Command approvals follow the provider's custom configuration.",
    "Asks before contacting other bots.",
    "Can't use a computer.",
    "Profile proposal cards require your approval.",
    "Knows how to triage incoming bug reports.",
    "Listens for “Orders” webhooks.",
  ];

  it("read exactly as the server wrote them in English", () => {
    for (const line of lines) expect(overviewLineText(line)).toBe(line);
    expect(recentChangeText("soul: 120 → 340 bytes")).toBe("role instructions: 120 → 340 bytes");
    expect(recentChangeText("title: Writer → Editor")).toBe("job: Writer → Editor");
    expect(recentChangeText("description: old → new")).toBe("public display description: old → new");
  });

  it("are worded in Chinese, the app names, folders, quotes and department names kept as data", () => {
    setLocale("zh");
    expect(lines.map((line) => overviewLineText(line))).toEqual([
      "可以使用 2 个已连接的应用：gmail, googlecalendar。",
      "可以使用 1 个已连接的应用：gmail。",
      "作为总BOT协调它的分组。",
      "还可以协调这些分组：General, Research。",
      "无法检查已连接的应用。",
      "在 /Users/me/project 中工作。",
      "命令审批遵循提供方的自定义配置。",
      "联系其他机器人之前会先询问。",
      "无法使用电脑。",
      "配置提议卡片需要你的批准。",
      "懂得triage incoming bug reports。",
      "监听“Orders”webhook。",
    ]);
    expect(overviewLineText("Computer preference: Local VM, which isn't available on My Cloud.")).toBe("工作位置：私有桌面，它在 My Cloud 上不可用。");
    expect(recentChangeText("soul: 120 → 340 bytes")).toBe("角色设定: 120 → 340 bytes");
    expect(recentChangeText("mystery: a → b")).toBe("mystery: a → b");
    expect(overviewLineText("A line from a newer server.")).toBe("A line from a newer server.");
  });
});

describe("department names in the overview", () => {
  it("stay as data, and only the unnamed department the server marks is labelled", () => {
    setLocale("zh");
    expect(overviewLineText("May also coordinate these departments: General.", ["General"])).toBe("还可以协调这些分组：General。");
    expect(overviewLineText("May also coordinate these departments: Research, General.", ["Research, General"])).toBe("还可以协调这些分组：Research, General。");
    expect(overviewLineText("May also coordinate these departments: General, Research.", ["", "Research"])).toBe("还可以协调这些分组：通用, Research。");
    expect(overviewLineText("May also coordinate these departments: General, Research.")).toBe("还可以协调这些分组：General, Research。");
  });
});

describe("coordination lines from a server of any version", () => {
  const LINES: Array<[older: string, newer: string, chinese: string]> = [
    ["Can talk to 1 other bot in its section.", "Can talk to 1 other bot in its department.", "可以和它所在分组的 1 个其他机器人交谈。"],
    ["Can talk to 4 other bots in its section.", "Can talk to 4 other bots in its department.", "可以和它所在分组的 4 个其他机器人交谈。"],
    ["Can talk to 1 other bot in its allowed teams.", "Can talk to 1 other bot in its allowed departments.", "可以和它获准分组里的 1 个其他机器人交谈。"],
    ["Can talk to 3 other bots in its allowed teams.", "Can talk to 3 other bots in its allowed departments.", "可以和它获准分组里的 3 个其他机器人交谈。"],
    ["Coordinates its section as Chief of Staff.", "Coordinates its department as Chief of Staff.", "作为总BOT协调它的分组。"],
    ["May also coordinate these teams: General, Research.", "May also coordinate these departments: General, Research.", "还可以协调这些分组：General, Research。"],
  ];

  it("word an older server's line and a newer one's the same in Chinese, singular and plural", () => {
    setLocale("zh");
    for (const [older, newer, chinese] of LINES) {
      expect(overviewLineText(older), older).toBe(chinese);
      expect(overviewLineText(newer), newer).toBe(chinese);
    }
  });

  it("label the unnamed department when the server sends managedSections, and keep its names as data when it does not", () => {
    setLocale("zh");
    for (const line of ["May also coordinate these teams: General, Research.", "May also coordinate these departments: General, Research."]) {
      expect(overviewLineText(line, ["", "Research"]), line).toBe("还可以协调这些分组：通用, Research。");
      expect(overviewLineText(line), line).toBe("还可以协调这些分组：General, Research。");
    }
  });

  it("read in English byte for byte as the server sent them, with or without managedSections", () => {
    setLocale("en");
    for (const line of LINES.flatMap(([older, newer]) => [older, newer])) {
      expect(overviewLineText(line), line).toBe(line);
      expect(overviewLineText(line, ["", "Research"]), line).toBe(line);
    }
  });
});

describe("coordination across every department", () => {
  const lines = ["Can talk to all 3 other bots, in any department.", "Also in charge of these departments: General, Research.", "Can talk to the other bot.", "Talks only to the bots chosen for it."];

  it("keeps the server's English and translates the current coordination lines", () => {
    for (const line of lines) expect(overviewLineText(line, ["", "Research"])).toBe(line);
    setLocale("zh");
    expect(lines.map(line => overviewLineText(line, ["", "Research"]))).toEqual([
      "可以与任何分组的其他 3 个机器人交谈。",
      "另外负责这些分组：通用, Research。",
      "可以与另一个机器人交谈。",
      "只与为它选定的机器人交谈。",
    ]);
    expect(overviewLineText(lines[1]!)).toBe("另外负责这些分组：General, Research。");
  });
});

describe("a computer that is not on My Cloud, in English", () => {
  afterEach(() => vi.unstubAllGlobals());

  it.each(["en-US", "en-GB", "en-AU", "en-IN"])("reads as it did before (%s)", (region) => {
    vi.stubGlobal("navigator", { language: region });
    setLocale("en");
    expect(overviewLineText("Computer preference: Local VM, which isn't available on My Cloud.")).toBe("Works on: Local VM, which isn't available on My Cloud.");
    expect(overviewLineText("Computer preference: this computer, which isn't available on My Cloud.")).toBe("Works on: this computer, which isn't available on My Cloud.");
  });
});

it("translates current group summaries while preserving saved group names", () => {
  setLocale("zh");
  expect(overviewLineText("Can talk to all 2 other bots, in any group.")).toBe("可以与任何分组的其他 2 个机器人交谈。");
  expect(overviewLineText("Also in charge of these groups: Research department.", ["Research department"]))
    .toBe("另外负责这些分组：Research department。");
  expect(overviewLineText("Coordinates its group as Chief of Staff.")).toBe("作为总BOT协调它的分组。");
});
