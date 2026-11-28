import { afterEach, describe, expect, it } from "vitest";

import { activityText, routineLineText } from "./activity-text";
import { formatServerText } from "../../shared/server-text";
import { redactParams } from "../../shared/redact";
import en from "@/locales/en.json";
import { botLineText } from "./transcript-derivations";
import { routineRunText } from "./routine-display";
import type { RoutineRun } from "./routines";
import { serverLine } from "../../server/server-lines";
import "../../server/server-line-packs";
import { setLocale } from "./i18n";

afterEach(() => setLocale("en"));

describe("a delegating bot's resumed line", () => {
  it("shows the line in the language the server used without translating it twice", () => {
    const english = serverLine(undefined, "server.teammates.resumedQuestionRestart", { who: "Scout, Ada" });
    expect(english).toBe("Resumed with a question from Scout, Ada after a restart, reviewing");
    expect(activityText({}, english)).toBe(english);
    setLocale("zh");
    const portuguese = serverLine("zh", "server.teammates.resumedQuestionRestart", { who: "Scout, Ada" });
    expect(activityText({}, portuguese)).toBe("重启后已带着 Scout, Ada 的问题继续，正在查看");
    expect(activityText({}, english)).toBe(english);
  });
});

describe("server notices", () => {
  const resets = {
    name: "error: This Claude account has reached its weekly limit, which resets Oct 22, 3:00 PM (UTC). Until then, switch this bot to another AI or Claude account.",
    nameCode: "chat.notice.claudeLimitResets",
    nameParams: { limit: "chat.notice.part.weeklyLimit", meanwhile: "chat.notice.part.switchAccount", resetsAt: Date.UTC(2026, 9, 22, 15), timeZone: "UTC" },
  };
  const english = resets.name.slice("error: ".length);

  it("word the parts they name and the moment they reset, in the reader's language", () => {
    setLocale("zh");
    expect(activityText(resets, english)).toBe("这个 Claude 账号已达到每周上限，将在10月22日 15:00 (UTC)重置。在那之前，把这个机器人切换到别的 AI 或 Claude 账号。");
    expect(activityText({ nameCode: "chat.notice.usageLimit", nameParams: { provider: "Grok", detail: " (Grok says: \"quota\")" } }, "x"))
      .toBe("这个 Grok 账号已达到使用上限 (Grok says: \"quota\")。请等它重置，或把这个机器人切换到别的 AI。");
  });

  it("show the server's own English in English, and when a part or the zone cannot be worded", () => {
    expect(activityText(resets, english)).toBe(english);
    setLocale("zh");
    expect(activityText({ ...resets, nameParams: { ...resets.nameParams, timeZone: "Not/AZone" } }, english)).toBe(english);
    expect(activityText({ ...resets, nameParams: { ...resets.nameParams, limit: "chat.notice.part.inventedLater" } }, english)).toBe(english);
  });

  it("word a bot's fixed line, and leave its other lines as written", () => {
    setLocale("zh");
    expect(botLineText({ text: "English", textCode: "chat.notice.webhookHome", textParams: { name: "Orders" } }))
      .toBe("我回到了这台电脑，所以我的 webhook“Orders”在这里重新有了地址。请打开“自动化”，在“Orders”上选择“拷贝地址”，再粘贴到向它发送数据的应用里。");
    expect(botLineText({ text: "Hello" })).toBe("Hello");
  });
});

describe("a routine's fixed lines", () => {
  it("are worded by their code, and only a routines.server code", () => {
    expect(routineLineText("routines.server.nothingNew", "Nothing new since the last check")).toBe("Nothing new since the last check");
    setLocale("zh");
    expect(routineLineText("routines.server.nothingNew", "Nothing new since the last check")).toBe("自上次检查以来没有新内容");
    expect(routineLineText("chat.notice.resumingAfterRestart", "x")).toBe("x");
    expect(routineLineText(undefined, "x")).toBe("x");
  });
});

describe("a routine run's coded error and attention", () => {
  it.each([
    ["stalled", "the AI stalled", "AI 停滞了"],
    ["rateLimited", "a rate limit", "频率限制"],
    ["provider", "a temporary error", "临时错误"],
    ["failed", "a failure", "失败"],
  ])("composes the %s retry reason as a complete sentence", (part, english, portuguese) => {
    setLocale("zh");
    expect(routineLineText("routines.server.retryAfter", `Starting again shortly after ${english}: 429`, { why: `routines.server.part.${part}`, failure: "429" }))
      .toBe(`在 ${portuguese} 之后不久重新开始：429`);
  });

  const limitWait = "Waiting for the AI's usage limit to reset; this run starts again at Oct 22, 3:00 PM (UTC)";
  const params = { resets: "Oct 22, 3:00 PM (UTC)", resetsAt: Date.UTC(2026, 9, 22, 15), timeZone: "UTC" };

  it("words parts and moments, and only while the field still reads as the line's English", () => {
    setLocale("zh");
    expect(routineLineText("routines.server.limitWait", limitWait, params)).toBe("正在等 AI 的使用上限重置；这次运行会在 10月22日 15:00 (UTC) 重新开始");
    expect(routineLineText("routines.server.retryAfter", "Starting again shortly after a rate limit: 429", { why: "routines.server.part.rateLimited", failure: "429" }))
      .toBe("在 频率限制 之后不久重新开始：429");
    expect(routineLineText("routines.server.limitWait", "The routine was paused before this run started", params)).toBe("The routine was paused before this run started");
    expect(routineLineText("settings.title", "Settings")).toBe("Settings");
  });
});

describe("data that looks like a catalog key", () => {
  it("is shown as written: only the params a line declares as references are looked up", () => {
    setLocale("zh");
    expect(botLineText({ text: "x", textCode: "chat.notice.webhookHome", textParams: { name: "chat.notice.part.switchAccount" } }))
      .toContain("我的 webhook“chat.notice.part.switchAccount”");
    expect(activityText({ nameCode: "chat.notice.claudeLimitSaid", nameParams: { limit: "chat.notice.part.weeklyLimit", meanwhile: "chat.notice.part.chooseModel", said: "chat.notice.part.switchAccount" } }, "x"))
      .toBe("这个 Claude 账号已达到每周上限（Claude 说：“chat.notice.part.switchAccount”）。目前请为这个机器人另选一个模型。");
    expect(routineLineText("routines.server.waitingToStart", "Waiting to start: routines.server.part.stalled", { failure: "routines.server.part.stalled" }))
      .toBe("等待开始：routines.server.part.stalled");
  });
});

describe("what a reader is shown of a stored line", () => {
  const SECRET = `sk-ant-${"a1B2".repeat(8)}`;

  it("never holds a secret its params were scrubbed of", () => {
    setLocale("zh");
    const textParams = redactParams({ name: SECRET });
    expect(botLineText({ text: "x", textCode: "chat.notice.webhookHome", textParams })).not.toContain(SECRET);
    expect(activityText({ nameCode: "chat.notice.goalWaiting", nameParams: redactParams({ name: SECRET }) }, "x")).not.toContain(SECRET);
  });

  it("is worded at the length limit, where the server cut the quoted failure to fit", () => {
    setLocale("zh");
    const params = { why: "routines.server.part.provider", failure: `${"x".repeat(450)}…` };
    const english = formatServerText(en["routines.server.retryAfter"], { ...params, why: en["routines.server.part.provider"] });
    expect(english.length).toBeLessThanOrEqual(500);
    expect(routineLineText("routines.server.retryAfter", english, params)).toMatch(/^在 临时错误 之后不久重新开始：x+…$/);
  });
});

describe("a run's coded engine error as the routine page shows it", () => {
  const whole = "This Claude account has reached its usage limit (Claude says: \"Weekly limit reached\"). For now, switch this bot to another AI or Claude account.";
  const params = { limit: "chat.notice.part.usageLimit", meanwhile: "chat.notice.part.switchAccount", said: "Weekly limit reached" };

  it("is worded while it is whole, and shown in English once the server cut it and dropped its code", () => {
    setLocale("zh");
    expect(routineRunText({ error: whole, errorCode: "chat.notice.claudeLimitSaid", errorParams: params } as unknown as RoutineRun, "error"))
      .toBe("这个 Claude 账号已达到使用上限（Claude 说：“Weekly limit reached”）。目前请把这个机器人切换到别的 AI 或 Claude 账号。");
    const cut = `This Claude account has reached its usage limit (Claude says: "${"x".repeat(500)}`.slice(0, 500);
    expect(routineRunText({ error: cut } as unknown as RoutineRun, "error")).toBe(cut);
    expect(routineRunText({ error: cut, errorCode: "chat.notice.claudeLimitSaid", errorParams: { ...params, said: "x".repeat(500) } } as unknown as RoutineRun, "error")).toBe(cut);
  });
});
