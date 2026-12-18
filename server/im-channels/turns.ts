import type { RuntimeEvent } from "../contracts.ts";
import type { DirectSendInput, DirectSendReceipt } from "../direct-send.ts";
import type { Store } from "../store.ts";
import type { PrivateChannelDeps } from "./private-channel.ts";

export function imTurnRunner(deps: {
  store: Pick<Store, "activePath">;
  subscribe(callback: (event: RuntimeEvent) => void): () => void;
  send(input: DirectSendInput): Promise<DirectSendReceipt>;
  interrupt(botId: string, threadId: string): Promise<void>;
  timeoutMs?: number;
}): PrivateChannelDeps["run"] {
  return input => new Promise<string>((resolve, reject) => {
    let finished = false, turnId: string | undefined;
    const finish = (text?: string) => {
      if (finished) return;
      finished = true; clearTimeout(timer); unsubscribe(); input.signal.removeEventListener("abort", abort);
      if (text !== undefined) resolve(text); else reject(new Error("IM turn did not complete"));
    };
    const abort = () => { void deps.interrupt(input.botId, input.threadId).catch(() => {}); finish(); };
    const unsubscribe = deps.subscribe(event => {
      if (event.threadId !== input.threadId || finished) return;
      if (event.type === "content.delta" && (!input.delta || event.streamKind !== "assistant_text" || event.synthetic)) return;
      if (turnId && event.turnId && turnId !== event.turnId) return;
      const path = deps.store.activePath(input.threadId), anchor = path.findIndex(message => message.role === "user" && message.sendId === input.sendId);
      if (anchor < 0 || path.slice(anchor + 1).some(message => message.role === "user")) return;
      if (event.type === "turn.started") turnId = event.turnId;
      if (event.type === "content.delta" && event.streamKind === "assistant_text" && (!event.botId || event.botId === input.botId)) input.delta?.(event.delta);
      if (event.type === "request.opened" && event.requestId) {
        const questions = event.questions?.map(question => `${question.question}${question.options ? ` (${question.options.map(option => option.label).join(" / ")})` : ""}`).join("\n");
        input.request({ id: event.requestId, threadId: input.threadId, kind: event.requestType === "permission" ? "permission" : "question", text: questions || event.summary });
      } else if (event.type === "request.resolved" && event.requestId) input.resolved(event.requestId);
      else if (event.type === "turn.completed") queueMicrotask(() => {
        if (finished) return;
        const messages = deps.store.activePath(input.threadId), index = messages.findIndex(message => message.sendId === input.sendId);
        if (index < 0 || messages.slice(index + 1).some(message => message.role === "user")) { finish(); return; }
        const replies = messages.slice(index + 1).filter(message => message.role === "bot" && message.kind === "text" && (!event.turnId || !message.turnId || message.turnId === event.turnId));
        const answer = replies.findLast(message => message.turnTerminal);
        if (event.ok && event.turnId && input.image) {
          const image = replies.filter(message => message.turnId === event.turnId).flatMap(message => message.attachments ?? []).find(item => item.kind === "image" && !item.fromTool && !item.source);
          if (image) input.image(image.path);
        }
        if (answer?.text) finish(answer.text); else finish(event.ok ? "" : undefined);
      });
    });
    const timer = setTimeout(abort, deps.timeoutMs ?? 15 * 60_000); timer.unref?.();
    input.signal.addEventListener("abort", abort, { once: true });
    if (input.signal.aborted) { abort(); return; }
    void deps.send({ botId: input.botId, threadId: input.threadId, text: input.text, sendId: input.sendId, personPresent: true, trigger: { kind: "owner" } }).catch(() => finish());
  });
}
