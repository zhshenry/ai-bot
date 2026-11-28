
import { describe, expect, it } from "vitest";

import en from "../../src/locales/en.json" with { type: "json" };
import { briefWords } from "./brief-words.ts";

describe("English brief words", () => {
  it("keeps retry wording in sync with the catalog", () => {
    expect(briefWords("en").tryAgainSoon).toBe(en["brief.row.tryAgainSoon"]);
  });

  it.each([0, 1, 3, 40])("keeps the caption for %i chats in sync with the catalog", (count) => {
    expect(briefWords("en").noticedAcross(count)).toBe(en["brief.row.noticedAcross"].replace("{count}", String(count)));
  });
});

describe("Chinese brief rows", () => {
  const words = briefWords("zh");

  it("keeps static rows in Chinese", () => {
    expect([words.intro, words.needsYou, words.nothingNeedsYou, words.waitingMany, words.didNotFinish, words.unsorted, words.signInAgain]).toEqual([
      "我会留意你的日历和邮件，并把需要你处理的事放在这里，每天一次，你回来时也会整理一次。想让我停止，或想让我关注什么，直接告诉我就行。",
      "需要你处理", "目前没有需要你处理的事。", "新邮件数量超过一次能读取的上限；其余的我接下来会整理。",
      "未完成", "我没有整理邮件，也没有准备会议", "请在设置的模型提供方中重新登录。",
    ]);
  });

  it.each([0, 1, 3, 40])("names %i emails and chats without changing the count", (count) => {
    expect(words.waitingCount(count)).toBe("你离开后又有 " + count + " 封新邮件；我接下来会整理。");
    expect(words.noticedAcross(count)).toBe("从 " + count + " 个对话中发现");
  });

  it("keeps app and bot names in the Chinese details", () => {
    expect(words.draftReply("Ada")).toBe("给 Ada 起草回复");
    expect(words.couldNotRead("Gmail")).toBe("无法读取 Gmail");
    expect(words.unsortedNote("Scout")).toBe("需要将 Scout 的 AI 设为 Claude 模型。你的日程、提醒和时间冲突仍会显示在这里。");
    expect(words.unpreparedNote("Scout")).toBe("需要将 Scout 的 AI 设为 Claude 模型。你的邮件仍会整理，你的日程、提醒和时间冲突会显示在这里。");
  });

  it("names both meetings in a calendar overlap", () => {
    expect(words.overlap("Planning", "Review")).toBe("Planning 和 Review 时间冲突");
  });

  it("resolves Chinese regions to Simplified Chinese and removed languages to English", () => {
    expect(briefWords("zh-Hant-TW")).toBe(words);
    for (const code of ["de", "es", "fr", "hi", "it", "ja", "ko", "pl", "pt-br", "ru", "tr", "uk", "vi"]) {
      expect(briefWords(code)).toBe(briefWords("en"));
    }
  });
});
