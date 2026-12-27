import { IncomingMessage, ServerResponse } from "node:http";
import { Socket } from "node:net";
import { describe, expect, it, vi } from "vitest";

import type { Message } from "../store.ts";
import { PASS } from "../routes/table.ts";
import { createSideJobs, type SideJobInstance, type SideJobsDeps, type SideJobText } from "../side-jobs.ts";
import { beginReply } from "./reply.ts";
import { createCardRetry } from "./retry.ts";

const fence = (code: string, ref?: string) =>
  '```aibot-ui title="试算"' + (ref ? ' data="' + ref + '"' : "") + "\n" + code + "\n```";
const metric = 'function Trial(){return <Metric label="产能" value={90}/>}';
const replacement = fence(metric);
const path = "/api/threads/thread/intelligent-ui/answer/retry/ui-1";
const tableGrant = { binding: { ref: "result" as const, revision: "revision", sourceMessageId: "table" },
  prompt: "已授权表格的字段结构", summary: "表格摘要" };
const documentGrant = { binding: { ref: "document" as const, revision: "doc-version", sourceMessageId: "question" },
  prompt: "文稿使用 data.original 和 data.revised。", summary: "文稿摘要" };

function setup(access?: ReturnType<Parameters<typeof createCardRetry>[1]["grant"]>, inputRef = access?.binding.ref) {
  const broken = fence("function OldCard(){return <UnknownWidget/>}", inputRef);
  const projected = beginReply(access, () => true).project("initial", "正文结论。\n" + broken + "\n保留后文。", true, false)!;
  const messages: Message[] = [
    { role: "user", kind: "text", id: "earlier", text: "不相关的上轮问题", at: 1 },
    { role: "user", kind: "text", id: "question", text: "工单产能试算", at: 2 },
    { role: "bot", kind: "text", id: "answer", requestMessageId: "question", at: 3, ...projected },
  ];
  const state = { enabled: true, owner: true, busy: false, instance: {}, model: "chosen", access };
  const generate = vi.fn<SideJobText["generateText"]>().mockResolvedValue(replacement);
  const patchMessage = vi.fn((_thread: string, _id: string, patch: Partial<Message>): Message | null => {
    messages[2] = { ...messages[2], ...patch };
    return messages[2];
  });
  const grant = vi.fn(() => state.access);
  const retry = createCardRetry({ activePath: () => messages, patchMessage }, {
    canRead: (_, thread) => thread === "thread" && state.enabled && state.owner, grant,
  }, () => state.busy ? undefined : { instance: state.instance, model: state.model, generate });
  let disconnect = () => {};
  async function request(urlPath = path, method = "POST") {
    const req = new IncomingMessage(new Socket());
    const res = new ServerResponse(req);
    disconnect = () => { res.emit("close"); };
    const reply = { status: 0, body: undefined as unknown };
    const result = await retry({
      req, res, method, url: new URL(urlPath, "http://localhost"), path: urlPath, auth: { kind: "loopback", scopes: ["admin"] },
      readBody: async () => { throw new Error("A retry cannot accept client-supplied instructions"); },
      json: (_, status, body) => { reply.status = status; reply.body = body; },
    });
    req.destroy();
    if (result === PASS) return { status: 0, body: PASS };
    expect(res.getHeader("cache-control")).toBe("no-store");
    return reply;
  }
  return { messages, state, generate, request, patchMessage, disconnect: () => disconnect() };
}

describe("manual card retry", () => {
  it("replaces the failed block once while preserving the conclusion, adjacent prose and identifiers", async () => {
    const f = setup();
    const before = f.messages[2];
    expect(before.blocks?.[1]).toMatchObject({ kind: "interactive", blockId: "ui-1", issue: expect.any(String), retry: {} });
    f.generate.mockResolvedValue("改写正文不生效。\n" + replacement.replace('title="试算"', 'title="模型的新标题"'));
    const pending = f.request();
    expect((await f.request()).status).toBe(409);
    expect(await pending).toEqual({ status: 200, body: { ok: true } });
    expect((await f.request()).status).toBe(409);
    expect(f.generate).toHaveBeenCalledOnce();
    expect(f.patchMessage).toHaveBeenCalledOnce();
    expect(f.patchMessage).toHaveBeenCalledWith("thread", "answer", { blocks: [
      before.blocks![0], { kind: "interactive", blockId: "ui-1", title: "试算", program: expect.objectContaining({ version: 1 }) },
      before.blocks![2],
    ] });
    expect(f.messages[2].text).toBe(before.text);
    const [prompt, options] = f.generate.mock.calls[0];
    expect(prompt).toContain("工单产能试算");
    expect(prompt).toContain("正文结论");
    expect(prompt).not.toMatch(/不相关的上轮问题|OldCard|UnknownWidget/);
    expect(options).toMatchObject({ timeoutMs: 60_000, signal: expect.any(AbortSignal) });
  });

  it("rejects unsupported routes, wrong answers, withdrawn access and attempts to retry unauthorized data", async () => {
    const f = setup();
    expect((await f.request(path, "GET")).status).toBe(405);
    expect((await f.request(path.replace("ui-1", "ui-5"))).body).toBe(PASS);
    for (const target of [path.replace("answer", "another"), path.replace("ui-1", "ui-2"), path.replace("/thread/", "/elsewhere/")]) {
      expect((await f.request(target)).status).toBe(409);
    }
    f.state.owner = false;
    expect((await f.request()).status).toBe(409);
    f.state.owner = true;
    f.state.enabled = false;
    expect((await f.request()).status).toBe(409);
    expect(f.generate).not.toHaveBeenCalled();
    const wrong = setup(undefined, "result");
    expect(wrong.messages[2].blocks?.[1]).not.toHaveProperty("retry");
    expect((await wrong.request()).status).toBe(409);
    expect(wrong.generate).not.toHaveBeenCalled();
  });

  it("never starts a generation for automated, cancelled or cross-turn requests", async () => {
    const cases: Partial<Message>[] = [{ automated: true }, { relayed: true }, { via: "api" }, { requestCancelled: true },
      { aside: true }, { peerAsk: { botId: "another", name: "Peer" } }, { text: "x".repeat(32_001) }];
    for (const patch of cases) {
      const f = setup();
      f.messages[1] = { ...f.messages[1], ...patch };
      expect((await f.request()).status).toBe(409);
      expect(f.generate).not.toHaveBeenCalled();
    }
    const cross = setup();
    cross.messages[2].requestMessageId = "earlier";
    expect((await cross.request()).status).toBe(409);
    expect(cross.generate).not.toHaveBeenCalled();
  });

  it("drops late answers when the active branch, question, conclusion, model, engine, permission or target changes", async () => {
    type Fixture = ReturnType<typeof setup>;
    const changes: ((f: Fixture) => void)[] = [
      f => { f.state.enabled = false; }, f => { f.state.owner = false; }, f => { f.state.busy = true; },
      f => { f.state.instance = {}; }, f => { f.state.model = "different"; },
      f => { f.messages.push({ ...f.messages[1], id: "next" }); },
      f => { f.messages[1] = { ...f.messages[1], text: "新问题" }; },
      f => { f.messages[2] = { ...f.messages[2], text: "另一条结论" }; },
      f => { f.messages[2].blocks = structuredClone(f.messages[2].blocks); },
    ];
    for (const change of changes) {
      const f = setup();
      f.generate.mockImplementation(async () => { change(f); return replacement; });
      expect((await f.request()).status).toBe(409);
      expect(f.generate).toHaveBeenCalledOnce();
      expect(f.patchMessage).not.toHaveBeenCalled();
    }
  });

  it("aborts a disconnected request and only acknowledges a persisted replacement", async () => {
    const f = setup();
    const before = structuredClone(f.messages);
    f.generate.mockImplementationOnce(async (_, options) => {
      f.disconnect();
      options!.signal!.throwIfAborted();
      return replacement;
    });
    await f.request();
    expect(f.generate.mock.calls[0][1]?.signal?.aborted).toBe(true);
    expect(f.patchMessage).not.toHaveBeenCalled();
    f.patchMessage.mockReturnValueOnce(null);
    expect((await f.request()).status).toBe(409);
    expect(f.messages).toEqual(before);
    expect((await f.request()).status).toBe(200);
  });

  it("binds the replacement to the original data grant and refuses a lost, stale or omitted source", async () => {
    const f = setup(tableGrant);
    const renewed = { ...tableGrant, binding: { ...tableGrant.binding, revision: "v2" } };
    f.state.access = renewed;
    expect((await f.request()).status).toBe(409);
    expect(f.generate).not.toHaveBeenCalled();
    f.state.access = tableGrant;
    expect((await f.request()).status).toBe(502);
    f.generate.mockResolvedValue(fence(metric, "document"));
    expect((await f.request()).status).toBe(502);
    f.generate.mockImplementationOnce(async () => { f.state.access = undefined; return fence(metric, "result"); });
    expect((await f.request()).status).toBe(409);
    expect(f.patchMessage).not.toHaveBeenCalled();
    f.state.access = tableGrant;
    f.generate.mockResolvedValue(fence(metric, "result"));
    expect((await f.request()).status).toBe(200);
    expect(f.messages[2].blocks?.[1]).toMatchObject({ program: { binding: tableGrant.binding } });
    expect(f.generate.mock.calls[0][0]).toContain(tableGrant.prompt);
  });

  it("keeps document content and the old conclusion out of the side prompt", async () => {
    const f = setup(documentGrant);
    f.messages[1].text = "原稿：用户提供的第一版\n修订稿：用户提供的第二版";
    f.generate.mockResolvedValue(fence("function Review({data}){return <Diff before={data.original} after={data.revised}/>}", "document"));
    expect((await f.request()).status).toBe(200);
    expect(f.generate.mock.calls[0][0]).not.toMatch(/用户提供的|正文结论|保留后文/);
    expect(f.messages[2].blocks?.[1]).toMatchObject({ program: { binding: documentGrant.binding } });
  });

  it("preserves the original on model failures, malformed output and extra cards, then permits a new attempt", async () => {
    const f = setup();
    const before = structuredClone(f.messages);
    f.generate.mockRejectedValueOnce(new Error("private provider detail"));
    expect(await f.request()).toEqual({ status: 502, body: { error: "card_generation_failed" } });
    for (const invalid of ["", "只有正文", replacement.slice(0,-3), replacement + "\n" + replacement,
      "x".repeat(65537), fence("function Bad(){return <NotSupported/>}")]) {
      f.generate.mockResolvedValueOnce(invalid);
      expect((await f.request()).status).toBe(502);
    }
    expect(f.messages).toEqual(before);
    expect(f.patchMessage).not.toHaveBeenCalled();
    expect((await f.request()).status).toBe(200);
  });
});

it("uses only an enabled own one-off text call under the current model, budget and usage accounting", async () => {
  const background = vi.fn(async () => "unexpected agent call");
  let instance: SideJobInstance = {
    instanceId: "own", driverKind: "pi-agent", enabled: true, models: { default: "default", options: [] },
    adapter: { capabilities: { agentsMcp: true } }, generateMemoryText: background,
  };
  const helper = vi.fn(() => ({ instanceId: "helper" }));
  const budget = vi.fn(() => {});
  const book = vi.fn();
  const deps: SideJobsDeps = {
    bot: () => ({ id: "bot", name: "Bot", threadId: "thread", modelSelection: { instanceId: "own" } }),
    instance: () => instance, refusal: () => undefined, helper, assertWithinBudget: budget, book,
    smallModels: { refused: () => new Set(), remember: vi.fn() },
  };
  const jobs = createSideJobs(deps);
  const pick = () => jobs.text("interactive-card", "bot", { instance, model: "chosen" });
  expect(pick()).toBeNull();
  let resolved = "chosen";
  instance.generateText = async (prompt, options) => {
    expect(options?.fallback).toBeUndefined();
    expect(options?.model).toBe("chosen");
    options?.checkModel?.(resolved);
    options?.onUsage?.({ model: resolved, input: 10, output: 12 });
    return prompt;
  };
  instance = { ...instance, enabled: false };
  expect(pick()).toBeNull();
  instance = { ...instance, enabled: true };
  deps.modelAllowed = () => false;
  expect(pick()).toBeNull();
  deps.modelAllowed = () => true;
  resolved = "other";
  await expect(pick()!.generateText("trial")).rejects.toThrow();
  budget.mockImplementationOnce(() => { throw Error("budget"); });
  resolved = "chosen";
  await expect(pick()!.generateText("trial")).rejects.toThrow("budget");
  expect(book).not.toHaveBeenCalled();
  await expect(pick()!.generateText("trial")).resolves.toBe("trial");
  expect(book).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
    botId: "bot", model: "chosen", input: 10, output: 12, threadId: expect.stringMatching(/^interactive-card-/),
  }), true, "thread");
  expect(helper).not.toHaveBeenCalled();
  expect(background).not.toHaveBeenCalled();
});
