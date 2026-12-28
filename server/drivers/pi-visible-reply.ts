import { channel } from "node:diagnostics_channel";
import type { AssistantMessage } from "@earendil-works/pi-ai";

export const visibleReplyGuidance = "Write only user-facing text in the user's language. Keep private plans, approval notes and tool reminders out of replies. Before a tool, give only useful progress or say nothing. For status questions report the last verified result, blockers and any side effects before continuing. Do not treat a question as permission for further writes.";

const diagnostics = channel("ai-bot.pi.visible-reply");
const LIMIT = 2048;
const chinese = ["用户问", "用户说", "执行 eval", "没有技能。", "SKILL.md 要", "用 document.", "调用 agent_browser_"];
const starts = [...chinese.map(s => s.toLowerCase()), "user approved ", "user has approved ", "the user approved ", "the user has approved "];
const browserStarts = ["点击", "刚才", "又被", "按钮", "可能", "之前", "再试", "先试", "我先试", "换成", "改用", "尝试", "如果失败", "the click", "click", "let me try", "i'll try", "try ", "blocked", "maybe "];
const candidate = (prefix: string, options: string[]) => options.some(start => start.startsWith(prefix) || prefix.startsWith(start));

function browserDraft(text: string, request: string) {
  if (/解释|示例|翻译|原文|代码|参数含义|分析(?:这|下|一下|原因)|explain|example|translate|debug/i.test(request)) return 0;
  const tool = /\b(?:field|snapshot|inspect|checkpoint|ref|selector|css|eval|agent_browser_\w+)\b|human\s*[:=]|选择器/i;
  const plan = /(?:再试|先试|可以试|改用|换成|尝试|如果失败|失败再|试一下|试用|\btry\b|if that fails|let me)/i;
  let end = 0, steps = 0, parameters = 0;
  for (const part of text.matchAll(/.*?(?:[。！？]+|[.!?]+(?=\s|$)|\n|$)\s*/gu)) {
    const sentence = part[0];
    if (!sentence.trim()) continue;
    if (request.includes(sentence.trim()) || /^\s*(?:[>“「]|\x60{3})/.test(sentence)) break;
    if (/正在|已暂停|尚未|请你|已停止|I[’']m checking/i.test(sentence)) break;
    if (plan.test(sentence)) steps++;
    else if (!/被拦|失败|之前|可能|按钮|blocked|failed|maybe/i.test(sentence)) break;
    if (tool.test(sentence)) parameters++;
    end = part.index + sentence.length;
  }
  return steps && parameters && (steps > 1 || parameters > 1 || /失败再|if that fails|human\s*[:=]/i.test(text.slice(0,end))) ? end : 0;
}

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

const scanStarts = ["unchanged.", "no updates.", "no changes.", "same as before.", "nothing relevant here.", "empty.",
  "continue", "next conversation.", "moving on.", "all ", "没动。", "无变化。", "无更新。", "空群。", "继续。", "下一个。"];
const scanStep = /^(?:(?:unchanged|no updates|no changes|same as before|nothing relevant here|empty)\.\s*|(?:没动|无变化|无更新|空群)。\s*)?(?:continue[.!]|moving on\.|next conversation\.|继续。|下一个。|continue:\s*\d{6,}(?:[ ,，]+\d{6,})*\.?|all \d+ checked\.\s*now report\.)(?=\s|$|[\u3400-\u9fff])\s*/iu;

function scanPrefix(text: string, request: string, tools: boolean) {
  const lead = text.trimStart();
  let rest = lead;
  for (;;) {
    const part = scanStep.exec(rest)?.[0];
    if (!part || request.includes(part.trim())) break;
    rest = rest.slice(part.length);
  }
  if (rest === lead) return 0;
  if (!tools && (!rest || !/now report\.|continue:\s*\d{6}|(?:continue\.|继续。).*(?:continue\.|继续。)/is.test(lead.slice(0, lead.length - rest.length)))) return 0;
  return text.length - rest.length;
}

export function piVisibleReply(request: string, person: boolean) {
  let pending = "", released = false, cut = 0, awaitingTool = false;
  let previousStatus = "";
  const scan = !/解释|翻译|逐字|原文|示例|引用|代码|翻成|复述|\b(?:translate|quote|explain|example|verbatim|code)\b/i.test(request);
  return {
    push(delta: string) {
      if (released) return delta;
      pending += delta;
      if (awaitingTool) return "";
      const prefix = pending.trimStart().slice(0, 24).toLowerCase();
      const possibleScan = scan && candidate(prefix, scanStarts) && !/^all \D/.test(prefix);
      if (pending.length <= LIMIT && (candidate(prefix, starts) || candidate(prefix, browserStarts) || possibleScan)) return "";
      if (pending.length > LIMIT && candidate(prefix, browserStarts) && browserDraft(pending.slice(0,LIMIT), request)) {
        awaitingTool = true;
        return "";
      }
      if (pending.length > LIMIT) cut = draftLength(pending, request) || (scan ? scanPrefix(pending, request, false) : 0);
      released = true;
      const visible = pending.slice(cut);
      pending = "";
      return visible;
    },
    finish(message: AssistantMessage) {
      const text = message.content.flatMap(part => part.type === "text" ? [part.text] : []).join("");
      const tools = message.content.some(part => part.type === "toolCall");
      if (!released) cut = draftLength(text, request) || (scan ? scanPrefix(text, request, tools) : 0)
        || (tools && candidate(text.trimStart().slice(0, 24).toLowerCase(),browserStarts) ? browserDraft(text, request) : 0);
      const status = tools && scan && /^(?:unchanged\.|no updates\.|no changes\.|没动。|无变化。|无更新。)$/i.test(text.trim()) ? text.trim() : "";
      if (!released && status && status === previousStatus && !request.includes(status)) cut = text.length;
      previousStatus = status;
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
      awaitingTool = false;
      cut = 0;
      return result;
    },
  };
}
