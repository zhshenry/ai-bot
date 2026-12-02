import { expect, it, vi } from "vitest";
import type { RuntimeEvent } from "../contracts.ts";
import type { Message } from "../store.ts";
import { imTurnRunner } from "./turns.ts";

it("waits for the matching turn, relays questions and returns only the final Bot text", async () => {
  const messages: Message[] = [], unsubscribe = vi.fn(); let receive!: (event: RuntimeEvent) => void;
  const request = vi.fn(), resolved = vi.fn();
  const run = imTurnRunner({ store: { activePath: () => messages }, subscribe: callback => { receive = callback; return unsubscribe; }, interrupt: vi.fn(), send: vi.fn(async input => { messages.push({ role: "user", sendId: input.sendId } as Message); return { ok: true, threadId: input.threadId } as never; }) });
  const answer = run({ botId: "bot", threadId: "feishu-thread", text: "hello", sendId: "feishu:one", signal: new AbortController().signal, request, resolved });
  receive({ type: "request.opened", threadId: "other-thread", requestId: "ignored", summary: "not yours" } as RuntimeEvent); expect(request).not.toHaveBeenCalled();
  receive({ type: "request.opened", threadId: "feishu-thread", requestId: "question", requestType: "question", summary: "Choose", questions: [{ question: "Which?", options: [{ label: "A" }, { label: "B" }] }] } as RuntimeEvent);
  expect(request).toHaveBeenCalledWith({ id: "question", threadId: "feishu-thread", kind: "question", text: "Which? (A / B)" });
  receive({ type: "request.resolved", threadId: "feishu-thread", requestId: "question" } as RuntimeEvent); expect(resolved).toHaveBeenCalledWith("question");
  messages.push({ role: "bot", kind: "text", text: "progress" } as Message, { role: "bot", kind: "text", text: "final", turnTerminal: true } as Message);
  receive({ type: "turn.completed", threadId: "feishu-thread", ok: true } as RuntimeEvent); await expect(answer).resolves.toBe("final"); expect(unsubscribe).toHaveBeenCalledOnce();
});

it("interrupts and removes its listener when the channel is disconnected", async () => {
  const abort = new AbortController(), interrupt = vi.fn(async () => {}), unsubscribe = vi.fn();
  const run = imTurnRunner({ store: { activePath: () => [] }, subscribe: () => unsubscribe, interrupt, send: vi.fn(async () => ({ ok: true } as never)) });
  const answer = run({ botId: "bot", threadId: "im", text: "hello", sendId: "one", signal: abort.signal, request: vi.fn(), resolved: vi.fn() });
  abort.abort(); await expect(answer).rejects.toThrow(/did not complete/); expect(interrupt).toHaveBeenCalledWith("bot", "im"); expect(unsubscribe).toHaveBeenCalledOnce();
});
