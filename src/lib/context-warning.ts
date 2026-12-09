import type { Bot, Group, InstanceInfo, Message, TaskUsage } from "@/state/store";
import { configuredContextBudget } from "./context-usage";
import { contextShare } from "./usage";

export const CONTEXT_WARNING_PERCENT = 80;

export function compactedSinceReading(messages: readonly Pick<Message, "role" | "kind">[]): boolean {
  const compaction = messages.findLastIndex((message) => message.kind === "compaction");
  if (compaction < 0) return false;
  const reply = messages.findLastIndex((message) => message.role === "bot" && message.kind === "text");
  return compaction > reply;
}

/** The header pill's reading, from 80% of a known window until the conversation is compacted. The message box's
 * context button keeps a reading for every thread, so the header stays quiet below that. */
export interface ThreadContextReading {
  tokens: number;
  window: number;
  percent: number;
}

export function threadContextWarning(usage: TaskUsage | undefined, messages: readonly Pick<Message, "role" | "kind">[], budget?: number): ThreadContextReading | null {
  const measured = usage?.context && budget !== undefined ? { ...usage, context: { ...usage.context, window: budget } } : usage;
  const share = measured ? contextShare(measured) : null;
  if (!share || share.window === undefined || share.percent === undefined || share.percent < CONTEXT_WARNING_PERCENT) return null;
  if (compactedSinceReading(messages)) return null;
  return { tokens: share.tokens, window: share.window, percent: share.percent };
}

export function roomContextWarnings(group: Pick<Group, "memberContext">, members: readonly Bot[], instances: readonly InstanceInfo[] = []):
  Array<{ bot: Bot; tokens: number; percent: number; requested: boolean }> {
  return members.flatMap((bot) => {
    const reading = group.memberContext?.[bot.id];
    const window = configuredContextBudget(bot.modelSelection, instances) ?? reading?.window;
    if (!reading || !window || !(window > 0)) return [];
    const percent = Math.min(999, Math.round((reading.tokens / window) * 100));
    return percent >= CONTEXT_WARNING_PERCENT ? [{ bot, tokens: reading.tokens, percent, requested: reading.compactRequested === true }] : [];
  });
}
