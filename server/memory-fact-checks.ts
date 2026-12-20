import { statedInConversation } from "./memory-capture.ts";
import type { DreamConversation } from "./memory-dream.ts";
import { redactSecretsInText } from "./redact.ts";

const LOCATION = /https?:\/\/[^\s<>[\]()]+|(?:~\/|(?<![\p{L}\p{N}])\/[\p{L}_.]|[A-Za-z]:\\)[^\s<>[\](),;]*/gu;
const NUMBER = /\p{N}+(?:[.,:/-]\p{N}+)*%?/gu;
const matches = (text: string, pattern: RegExp) => [...text.matchAll(pattern)].map((m) => m[0].toLowerCase().replace(/[.,:;!?'"]+$/u, ""));

export function groundedDetails(text: string, source: string) {
  return [NUMBER, LOCATION].every((pattern) => matches(text, pattern).every((value) => matches(source, pattern).includes(value)));
}

export function checkDreamFacts(text: string, from: readonly number[], evidence: readonly string[] | undefined, chats: readonly DreamConversation[]): boolean {
  if (!evidence || evidence.length !== from.length || redactSecretsInText(text) !== text) return false;
  const citedMessages = new Set<string>();
  for (let i = 0; i < from.length; i++) {
    const quote = evidence[i];
    if (!quote?.trim()) return false;
    const stated = chats[from[i]! - 1]?.lines.some((line) => line.by === "person" && line.text.includes(quote)
      && statedInConversation({ text, kind: "fact", aboutUser: false, evidence: quote }, [{ person: line.text, bot: "" }], true));
    if (!stated) return false;
    const conversation = chats[from[i]! - 1]!;
    const line = conversation.lines.findIndex((line) => line.by === "person" && line.text.includes(quote));
    const id = conversation.segment?.lineIds[line];
    if (id) {
      const source = `${conversation.threadId}#${id}`;
      if (citedMessages.has(source)) return false;
      citedMessages.add(source);
    }
  }
  return groundedDetails(text, evidence.join("\n"));
}
