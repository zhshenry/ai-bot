import { channel } from "node:diagnostics_channel";
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { AssistantMessage, TextContent } from "@earendil-works/pi-ai";
import { piVisibleReply } from "./pi-visible-reply.ts";

const diagnostics = channel("ai-bot.pi.reply-delivery");

// Pi 1.6 supplies a Responses item phase in the v1 text signature at block end.
function phase(part: TextContent) {
  if (!part.textSignature?.startsWith("{")) return;
  try {
    const value = JSON.parse(part.textSignature);
    if (value.v === 1 && typeof value.id === "string" && (value.phase === "commentary" || value.phase === "final_answer")) return value.phase as "commentary" | "final_answer";
  } catch { return; }
}

type ResponseItem = {
  type?: string; id?: string; phase?: string; role?: string;
  content?: { type?: string; text?: string; refusal?: string }[];
};

// Pi 1.6 may omit text from a terminal-only Responses snapshot or repeat a replayed output_item.done.
export function responseTextSnapshot() {
  const items = new Map<string, { index: number; part: TextContent; phase?: string }>();
  function add(item: ResponseItem, index: number) {
    if (item?.type !== "message" || item.role !== "assistant" || typeof item.id !== "string" || !item.id || !Array.isArray(item.content)) return;
    const text = item.content.map(c => c?.type === "output_text" ? c.text : c?.type === "refusal" ? c.refusal : "").join("");
    const previous = items.get(item.id);
    const phase = item.phase === "commentary" || item.phase === "final_answer" ? item.phase : previous?.phase;
    if (!text && !previous) return;
    const textSignature = JSON.stringify({ v: 1, id: item.id, phase });
    items.set(item.id, { index, phase, part: { type: "text", text: text || previous!.part.text, textSignature } });
  }
  return {
    observe(event: unknown) {
      const e = event as { type?: string; output_index?: number; item?: ResponseItem; response?: { output?: ResponseItem[] } };
      if (e?.type === "response.output_item.done" && e.item) add(e.item, e.output_index ?? items.size);
      if ((e?.type === "response.completed" || e?.type === "response.incomplete") && Array.isArray(e.response?.output)) e.response.output.forEach(add);
    },
    apply(message: AssistantMessage) {
      if (message.stopReason === "error" || message.stopReason === "aborted") return;
      const calls = new Map<string, string>();
      const unique = [];
      for (const part of message.content) {
        if (part.type !== "toolCall" || !part.id) { unique.push(part);continue; }
        const signature = JSON.stringify([part.name, part.arguments]);
        const previous = calls.get(part.id);
        if (previous && previous !== signature) {
          message.content = [];
          message.stopReason = "error";
          message.errorMessage = "Conflicting tool calls with the same ID. The conflicting actions were not executed.";
          return;
        }
        if (!previous) unique.push(part);
        calls.set(part.id, signature);
      }
      message.content = unique;
      if (!items.size) return;
      const text = [...items.values()].sort((a, b) => a.index - b.index).map(row => row.part);
      let at = 0;
      message.content = message.content.flatMap<AssistantMessage["content"][number]>(part =>
        part.type !== "text" ? [part] : at < text.length ? [text[at++]!] : []);
      message.content.push(...text.slice(at));
      items.clear();
    },
  };
}

export function providerRefused(event: unknown): boolean {
  if (!event || typeof event !== "object") return false;
  const e = event as { type?: string; choices?: { delta?: { refusal?: string }; finish_reason?: string }[];
    delta?: { stop_reason?: string }; item?: { content?: { type?: string }[] };
    response?: { incomplete_details?: { reason?: string }; output?: { content?: { type?: string }[] }[] } };
  return e.type === "response.refusal.delta" || e.type === "response.refusal.done" ||
    (e.type === "response.output_item.done" && Array.isArray(e.item?.content) && e.item.content.some(c => c?.type === "refusal")) ||
    e.delta?.stop_reason === "refusal" || e.response?.incomplete_details?.reason === "content_filter" ||
    (Array.isArray(e.response?.output) && e.response.output.some(item => Array.isArray(item?.content) && item.content.some(c => c?.type === "refusal"))) ||
    (Array.isArray(e.choices) && e.choices.some(c => c?.delta?.refusal || c?.finish_reason === "content_filter"));
}

function mixedDraft(text: string, request: string) {
  if (!text.trim() || request.includes(text.trim()) || /翻译|逐字|原文|示例|引用|复述|解释|分析这段|\b(?:translate|quote|explain|example|verbatim|repeat exactly)\b/i.test(request)) return false;
  const prose = text.replace(/\x60{3}[\s\S]*?(?:\x60{3}|$)/g, "").replace(/\x60[^\x60\n]*\x60|^\s*(?:>|[|]|“|「|").*$/gm, "");
  const directing = /\b(?:report|respond|say|tell)(?: to)? (?:the )?user\s*[:：]|(?:向用户汇报|回复用户|告诉用户)\s*[:：]/i.test(prose);
  const candidate = /(?:^|[.!?。！？\n])\s*(?:message|draft|candidate|final (?:reply|answer)|候选答复|回复草稿)\s*[:：]/im.test(prose);
  const editing = /\bkeep (?:it |the (?:message|answer) )?(?:short|brief|concise)\b|\bdo not mention\b|保持简短|不要提及/i.test(prose);
  return (directing && (candidate || editing)) || (candidate && editing && /(?:^|\n)\s*(?:note|备注)\s*[:：]/i.test(prose));
}

export function plainReplyStream(request: string, safe: (text: string) => string) {
  let pending = "", held = false;
  return (delta: string) => {
    if (held) return "";
    pending += delta;
    if (!delta.includes("\n")) return "";
    const end = pending.lastIndexOf("\n\n");
    if (end < 0) return "";
    const paragraph = pending.slice(0, end + 2);
    pending = pending.slice(end + 2);
    if (!/[。！？.!?]\s*$/u.test(paragraph) || /[\x60<>:：]|-----|\b(?:note|draft|candidate|report|message)\b/i.test(paragraph)
      || safe(paragraph) !== paragraph || piVisibleReply(request).push(paragraph) !== paragraph) {
      held = true;
      return "";
    }
    return paragraph;
  };
}

export function piReplyDelivery(request: string, safe: (text: string) => string) {
  const cleaner = piVisibleReply(request);
  const reported = new Set<string>();
  let hadTool = false;
  return {
    finish(message: AssistantMessage, recovering: boolean, released = "") {
      if (message.stopReason === "aborted" && released) {
        message.content = [{ type: "text", text: released }];
        return { text: released, replyRole: "answer" as const };
      }
      const tools = message.content.some(part => part.type === "toolCall");
      const parts = message.content.filter((p): p is TextContent => p.type === "text" && Boolean(p.text.trim()));
      const phases = new Map(parts.map(p => [p, phase(p)]));
      const final = parts.some(p => phases.get(p) === "final_answer");
      const commentary = parts.length > 0 && parts.every(p => phases.get(p) === "commentary");
      const intermediate = tools || commentary;
      const progress = intermediate || message.stopReason !== "stop" || message.rawStopReason === "pause_turn";
      // Pi 1.6 reuses this object for finishTurn, tool continuation and saved history.
      if (!commentary) message.content = message.content.filter(p => p.type !== "text" ||
        (final ? phases.get(p) === "final_answer" : phases.get(p) !== "commentary"));
      const cleaned = cleaner.finish(message).text;
      const text = safe(cleaned);
      const question = /[?？]\s*$/u.test(text) && /请|你|是否|要不要|\b(?:you|your|please|should I|which)\b/i.test(text);
      const blocker = hadTool && /(?:无法|没有权限|没有读取权限|被拒|不可用|受阻|需要你|requires? your|unable to|blocked|access denied|unavailable)/i.test(text);
      const draft = mixedDraft(text, request);
      const hold = message.stopReason === "aborted" || draft ||
        (intermediate && (recovering || final || !(question || blocker) || reported.has(text.trim())));
      const visible = hold ? (draft && message.stopReason !== "aborted" && text.startsWith(released) ? released : "") : text;
      diagnostics.publish({ protocol: message.api, phase: final ? "final" : commentary ? "commentary" : "unknown",
        kind: draft ? "mixed" : hold ? "suppressed" : progress ? "progress" : "answer",
        chars: cleaned.length, durationMs: message.durationMs, recovering });
      hadTool ||= tools;
      if (!hold && intermediate) reported.add(text.trim());
      if (hold || visible !== cleaned) {
        let replaced = false;
        message.content = message.content.filter(part => {
          if (part.type !== "text") return true;
          if (!visible || replaced) return false;
          part.text = visible;
          replaced = true;
          return true;
        });
      }
      return { text: visible, replyRole: progress || hold ? "progress" as const : "answer" as const };
    },
  };
}

export function replyRecoveryMessages(messages: AgentMessage[], request: AgentMessage, original: string, safe: (text: string) => string): AgentMessage[] {
  const from = messages.lastIndexOf(request);
  const current = from < 0 ? [] : messages.slice(from + 1);
  const ids = new Set(current.flatMap(m => m.role === "toolResult" && !m.isError ? [m.toolCallId] : []));
  const result: AgentMessage[] = [{ role: "user", content: safe(original), timestamp: request.timestamp }];
  for (const m of current) {
    if (m.role === "assistant") {
      const calls = m.content.flatMap(p => p.type === "toolCall" && ids.has(p.id) ? [{ type: p.type, id: p.id, name: p.name, arguments: {} }] : []);
      if (calls.length) result.push({ role: "assistant", api: m.api, model: m.model, provider: m.provider, usage: m.usage,
        timestamp: m.timestamp, stopReason: "toolUse", content: calls });
    } else if (m.role === "toolResult" && ids.has(m.toolCallId)) {
      const text = m.content.flatMap(p => p.type === "text" ? [p.text] : []).join("");
      result.push({ role: "toolResult", toolCallId: m.toolCallId, toolName: m.toolName, timestamp: m.timestamp,
        isError: false, content: [{ type: "text", text: safe(text) }] });
    } else if (m.role === "user" && typeof m.content === "string") {
      result.push({ role: "user", content: safe(m.content), timestamp: m.timestamp });
    }
  }
  return result;
}
