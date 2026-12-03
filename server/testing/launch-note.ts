import { TURN_CLOCK_LEAD } from "../turn-clock.ts";

// The volatile half of a bot's instructions rides in a new session's first
// user message (prompt-split.ts withVolatileNote, launch form) so the system
// prompt file stays the same for every session of the bot, and in a warm
// session's next message when it changed. Fakes fold it back into "the system
// prompt" they record and drop it from "the prompt", so a test reads both as
// the model receives them.
const LAUNCH_NOTE = /^<system-reminder>\nThis part of your instructions changes from turn to turn, so it arrives here instead of in the system prompt\. It replaces any earlier copy:\n\n([\s\S]*?)\n<\/system-reminder>(?:\n\n)?/;
const CHANGED_NOTE = /^<system-reminder>\nThis part of your instructions changed since this session started\. It replaces the earlier copy:\n\n([\s\S]*?)\n<\/system-reminder>(?:\n\n)?/;

const PI_NOTE = /^Context from AI Bot updated since this conversation started; it replaces any earlier copy:\n\n([\s\S]*?)\n\n(?=Current time when this message was sent:)/;

function splitNote<T>(pattern: RegExp, prompt: T): { note: string | null; prompt: T } {
  const message = (prompt as { message?: { content?: unknown } } | null)?.message;
  const content = message?.content;
  const strip = (text: string) => {
    const match = pattern.exec(text);
    return match ? { note: match[1]!, text: text.slice(match[0].length) } : null;
  };
  if (typeof content === "string") {
    const split = strip(content);
    if (split) return { note: split.note, prompt: { ...prompt, message: { ...message, content: split.text } } as T };
  } else if (Array.isArray(content)) {
    const at = content.findIndex((block: { type?: unknown; text?: unknown }) => block?.type === "text" && typeof block.text === "string");
    const split = at >= 0 ? strip(String(content[at].text)) : null;
    if (split) {
      const next = content.map((block, i) => (i === at ? { ...block, text: split.text } : block)).filter((_block, i) => i !== at || split.text);
      return { note: split.note, prompt: { ...prompt, message: { ...message, content: next } } as T };
    }
  }
  return { note: null, prompt };
}

export function splitLaunchNote<T>(prompt: T): { note: string | null; prompt: T } {
  const legacy = splitNote(LAUNCH_NOTE, prompt);
  return legacy.note === null ? splitNote(PI_NOTE, prompt) : legacy;
}

export function splitChangedNote<T>(prompt: T): { note: string | null; prompt: T } {
  return splitNote(CHANGED_NOTE, prompt);
}

export function piInstructions(turn: { systemPrompt?: string; system?: string; messages?: unknown[]; prompt?: unknown; text?: string }): string {
  let note = "";
  for (const item of [...(turn.messages ?? []), turn.prompt]) {
    const message = item as { role?: string; content?: unknown } | undefined;
    if (message?.role !== "user") continue;
    const split = splitLaunchNote({ message });
    if (split.note !== null) note = split.note;
    else if (typeof message.content === "string" && message.content.startsWith("The AI Bot context notes from earlier in this conversation have been cleared;"))
      note = "";
  }
  const current = turn.prompt as { content?: unknown } | undefined;
  const content = typeof current?.content === "string" ? current.content : Array.isArray(current?.content)
    ? current.content.map(block => block?.text ?? "").join("\n") : "";
  const prefix = "Context from AI Bot updated since this conversation started; it replaces any earlier copy:";
  if (turn.text && content.startsWith(prefix + "\n\n") && content.endsWith("\n\n" + turn.text))
    note = content.slice(prefix.length, -turn.text.length).trim();
  return [turn.systemPrompt ?? turn.system ?? "", note].filter(Boolean).join("\n\n");
}

export function withoutPiContext(text: string): string {
  if (!text.includes(TURN_CLOCK_LEAD)) return text;
  return splitLaunchNote({ message: { content: text } }).prompt.message.content;
}
