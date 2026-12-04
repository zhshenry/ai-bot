import { describe, expect, it, vi } from "vitest";
import { PASS, type RouteContext } from "./table.ts";
import { createTestingCapabilityRoute } from "./testing-capability.ts";

async function request(options: { key?: string; header?: string | string[]; body?: unknown; method?: string; path?: string } = { key: "fixture-key", header: "fixture-key" }) {
  const issue = vi.fn(() => "synthetic-capability");
  const readBody = vi.fn(async () => options.body ?? { botId: "bot", threadId: "thread" });
  let answer: { status: number; body: any } | undefined;
  const route = createTestingCapabilityRoute({ key: () => options.key, maxDepth: 4, hasBot: id => id === "bot", issue });
  const outcome = await route({ method: options.method ?? "POST", path: options.path ?? "/api/testing/internal-capability",
    req: { headers: { "x-ai-bot-test-capability": options.header } }, res: {}, readBody,
    json: (_res: unknown, status: number, body: unknown) => { answer = { status, body }; } } as unknown as RouteContext);
  return { answer, outcome, issue, readBody };
}

describe("isolated capability test route", () => {
  it.each([
    { key: undefined, header: "fixture-key" }, { key: "", header: "fixture-key" },
    { key: "fixture-key", header: undefined }, { key: "fixture-key", header: "wrong" },
    { key: "fixture-key", header: "other-value" }, { key: "fixture-key", header: ["fixture-key"] },
  ])("does not read or mint without the exact explicit fixture key: %j", async options => {
    const result = await request(options);
    expect(result.answer).toEqual({ status: 404, body: { error: "not found" } });
    expect(result.readBody).not.toHaveBeenCalled();
    expect(result.issue).not.toHaveBeenCalled();
  });

  it.each([
    { botId: "gone", threadId: "thread" }, { botId: "../bot", threadId: "thread" },
    { botId: "bot", threadId: "" }, { botId: "bot", threadId: "thread", depth: -1 },
    { botId: "bot", threadId: "thread", depth: 5 }, { botId: "bot", threadId: "thread", kind: "other" },
    { botId: "bot", threadId: "thread", kind: "phone" },
    { botId: "bot", threadId: "thread", skillAuthoring: "true" }, { botId: "bot", threadId: "thread", extra: true },
  ])("refuses malformed or unknown authority without minting: %j", async body => {
    const result = await request({ key: "fixture-key", header: "fixture-key", body });
    expect(result.answer).toEqual({ status: 400, body: { error: "invalid test capability" } });
    expect(result.issue).not.toHaveBeenCalled();
  });

  it("keeps restrictive defaults and issues exactly one token", async () => {
    const result = await request();
    expect(result.answer).toEqual({ status: 201, body: { token: "synthetic-capability" } });
    expect(result.issue).toHaveBeenCalledExactlyOnceWith({ botId: "bot", threadId: "thread", kind: "agents", depth: 0, skillAuthoring: false, deliversSavedFiles: false });
  });

  it.each(["agents", "connectors", "computer", "data", "email"])("retains an explicitly requested %s grant and the depth boundary", async kind => {
    const body = { botId: "bot", threadId: "thread", kind, depth: 4, skillAuthoring: true, deliversSavedFiles: true };
    const result = await request({ key: "fixture-key", header: "fixture-key", body });
    expect(result.answer?.status).toBe(201);
    expect(result.issue).toHaveBeenCalledExactlyOnceWith(body);
  });

  it.each([{ method: "GET" }, { path: "/api/other" }])("leaves unrelated requests to their own handler: %j", async other => {
    const result = await request({ ...other, key: "fixture-key", header: "fixture-key" });
    expect(result.outcome).toBe(PASS);
    expect(result.answer).toBeUndefined();
    expect(result.readBody).not.toHaveBeenCalled();
    expect(result.issue).not.toHaveBeenCalled();
  });
});
