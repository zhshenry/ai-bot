import { describe, expect, it } from "vitest";

import "./server-line-packs.ts";
import { serverLine } from "./server-lines.ts";

describe("serverLine", () => {
  it("writes the line in the language given, with its values filled in", () => {
    expect(serverLine("zh", "server.questions.notAsked", { question: "继续？" })).toBe("未询问（完全访问）：继续？");
    expect(serverLine(undefined, "server.questions.notAsked", { question: "Continue?" })).toBe("Not asked (Full access): Continue?");
  });

  it("reads a regional tag as its language, and a language it has no words for as English", () => {
    expect(serverLine("zh-Hant-TW", "server.questions.notAsked")).toBe(serverLine("zh", "server.questions.notAsked"));
    expect(serverLine("nl", "server.questions.notAsked")).toBe("Not asked (Full access): {question}");
  });

  it("leaves a {name} it was given no value for as it is", () => {
    expect(serverLine("en", "server.runs.didNotFinishWhy", {})).toBe("This run didn't finish: {detail}");
  });
});
