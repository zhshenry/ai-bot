import { channel } from "node:diagnostics_channel";
import type { AssistantMessage } from "@earendil-works/pi-ai";

export const visibleReplyGuidance = "Write only user-facing text in the user's language. Keep private plans, approval notes and tool reminders out of replies. Before a tool, give only useful progress or say nothing. For status questions report the last verified result, blockers and any side effects before continuing. Do not treat a question as permission for further writes.";

const diagnostics = channel("ai-bot.pi.visible-reply");
const LIMIT = 2048;
const chinese = ["用户问", "用户说", "执行 eval", "没有技能。", "SKILL.md 要", "用 document.", "调用 agent_browser_"];
const starts = [...chinese.map(s => s.toLowerCase()), "user approved ", "user has approved ", "the user approved ", "the user has approved "];
const step = /^(let me |also )?(?:add|apply|bump|change|check|edit|fix|modify|patch|read|run|set|update|use|write)\b/i;

function draftLength(text: string, request: string): number {
  const lead = text.slice(0, LIMIT).trimStart();
  const prefix = lead.slice(0, 24).toLowerCase();
  if (!starts.some(start => prefix.startsWith(start))) return 0;
  if (chinese.some(start => prefix.startsWith(start.toLowerCase()))) {
    let end = 0;
    const internal = /^(?:用户(?:问|说)[^。！？\n]{1,100}[。！？]\s*我(?:需要|应该|要|得|先)[^。！？\n]*|执行 eval\s+(?:click|fill|select)\b[^。！？\n]*|没有技能。\s*创建一个|SKILL\.md 要包含[^。！？\n]*|用 document\.querySelector[^。！？\n]*\.click\(\)|调用 agent_browser_\w+[^。！？\n]*)(?:[。！？…]+|\n|$)\s*/i;
    for (;;) {
      const match = internal.exec(lead.slice(end));
      if (!match || request.includes(match[0].trim()) || end + match[0].length === lead.length && text.length > LIMIT) break;
      end += match[0].length;
    }
    return end ? text.slice(0,LIMIT).length - lead.length + end : 0;
  }
  let imperative = false, self = false, end = 0;
  for (const boundary of lead.matchAll(/(?:[.!?]+(?=\s|[\u3400-\u9fff]|$)|\n|$)\s*/gu)) {
    const next = boundary.index + boundary[0].length;
    if (next === lead.length && text.length > LIMIT) break;
    const sentence = lead.slice(end, next).trim();
    if (!sentence || /[“«「>]|`/.test(sentence)) break;
    if (end > 0) {
      const action = step.exec(sentence);
      if (!action || (self && !action[1])) break;
      if (action[1]?.toLowerCase() === "let me ") self = true;
      else imperative = true;
    }
    end = next;
  }
  if (!self || !imperative || request.includes(lead.slice(0, end).trim())) return 0;
  return text.slice(0, LIMIT).length - lead.length + end;
}

export function piVisibleReply(request: string, person: boolean) {
  let pending = "", released = false, cut = 0;
  return {
    push(delta: string) {
      if (released) return delta;
      pending += delta;
      const prefix = pending.trimStart().slice(0, 24).toLowerCase();
      if (pending.length <= LIMIT && starts.some(start => start.startsWith(prefix) || prefix.startsWith(start))) return "";
      if (pending.length > LIMIT) cut = draftLength(pending, request);
      released = true;
      const visible = pending.slice(cut);
      pending = "";
      return visible;
    },
    finish(message: AssistantMessage) {
      const text = message.content.flatMap(part => part.type === "text" ? [part.text] : []).join("");
      const tools = message.content.some(part => part.type === "toolCall");
      if (!released) cut = draftLength(text, request);
      if (!tools && !(person && message.stopReason === "stop") && !text.slice(cut).trim()) cut = 0;
      const visible = text.slice(cut);
      if (cut) {
        // Pi Agent Core 1.6 reuses the message_end object for tool continuation, finishTurn and persisted history.
        let remaining = cut;
        message.content = message.content.filter(part => {
          if (part.type !== "text" || !remaining) return true;
          const count = Math.min(remaining, part.text.length);
          part.text = part.text.slice(count);
          remaining -= count;
          return Boolean(part.text);
        });
        diagnostics.publish({ protocol: message.api, model: message.model, removedChars: cut, tools,
          thinking: message.content.some(part => part.type === "thinking"), visible: Boolean(visible.trim()) });
      }
      const result = { text: visible, delta: released ? "" : pending.slice(cut) };
      pending = "";
      released = false;
      cut = 0;
      return result;
    },
  };
}
