import { describe, expect, it } from "vitest";
import { memoryLearningAllowed } from "./memory-learning.ts";

describe("memory learning sources", () => {
  it("allows a person's ongoing chat", () => {
    expect(memoryLearningAllowed({})).toBe(true);
  });

  it.each([
    undefined,
    { openedBy: { botId: "other", botName: "Other", kind: "work" } },
    { routineRunId: "scheduled" },
    { outside: true },
    { botApi: true },
    { imChannel: "weixin" },
    { private: true },
    { shared: true },
    { archivedAt: 0 },
  ] as Parameters<typeof memoryLearningAllowed>[0][])("refuses detached or external source %j", (task) => {
    expect(memoryLearningAllowed(task)).toBe(false);
  });
});
