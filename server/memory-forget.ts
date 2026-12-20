// "Forget X" reaches every note a bot keeps: MEMORY.md, its topic notes and their archive. About me is forgotten by the caller.
import { lstatSync } from "node:fs";
import { join } from "node:path";
import { mergeTopicText } from "./memory-topics.ts";

import type { AboutMe } from "./about-me.ts";
import { parseMemoryEntries, passageMatcher } from "./memory-entries.ts";
import { memoryFilter, type MemoryProfile } from "./memory-write-policy.ts";
import { clearForgotten, rememberForgotten } from "./profile-learned.ts";
import { editMemoryText, isMemoryTopicName, MEMORY_FILE_MAX_BYTES, isMemorySeed, listMemoryTopics, readMemoryText, updateMemory, workspaceDir, writeMemoryFile, writeMemoryTopic, type MemoryUpdate, type MemoryUpdateResult } from "./workspace.ts";

const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;

/** `text` without each note that mentions the passage: a dated entry judged by its fact, never by its source, and any
 * other line whole. Headings, blank lines and a topic's frontmatter stay. */
export function withoutMentions(text: string, mentions: (text: string) => boolean): { text: string; removed: string[] } {
  const lines = text.split("\n");
  const drop = new Set<number>();
  const entryLines = new Set<number>();
  const removed: string[] = [];
  for (const entry of parseMemoryEntries(text)) {
    for (let line = entry.line; line < entry.end; line += 1) entryLines.add(line);
    if (!mentions([entry.body, ...lines.slice(entry.line + 1, entry.end)].join("\n"))) continue;
    for (let line = entry.line; line < entry.end; line += 1) drop.add(line);
    removed.push(entry.body);
  }
  let frontmatter = lines[0]?.trim() === "---";
  lines.forEach((line, index) => {
    if (index > 0 && frontmatter && line.trim() === "---") {
      frontmatter = false;
      return;
    }
    if (frontmatter || entryLines.has(index) || line.trim().startsWith("#")) return;
    const bare = line.replace(BULLET, "").replace(/~~/g, "").trim();
    if (!bare || !mentions(bare)) return;
    drop.add(index);
    removed.push(bare);
  });
  return { text: lines.filter((_, index) => !drop.has(index)).join("\n"), removed };
}

function readNote(botId: string, relative: string): string | null {
  try {
    return readMemoryText(join(workspaceDir(botId), relative));
  } catch {
    return null;
  }
}

/** The facts removed, from MEMORY.md first. Each file is read and rewritten with no await in between. */
export function forgetInNotes(botId: string, mentions: (text: string) => boolean): string[] {
  const removed: string[] = [];
  const index = readNote(botId, "MEMORY.md");
  if (index !== null && !isMemorySeed(index)) {
    const kept = withoutMentions(index, mentions);
    if (kept.removed.length) {
      writeMemoryFile(botId, kept.text);
      removed.push(...kept.removed);
    }
  }
  for (const topic of listMemoryTopics(botId)) {
    const text = readNote(botId, join("memory", topic.name));
    if (text === null) continue;
    const kept = withoutMentions(text, mentions);
    if (!kept.removed.length) continue;
    writeMemoryTopic(botId, topic.name, kept.text);
    removed.push(...kept.removed);
  }
  return removed;
}

/** The person's own words started this turn: not another person's, not another bot's, not a room's. */
export function ownersOwnAsk(path: ReadonlyArray<{ role: string; kind?: string; sender?: unknown; peerAsk?: unknown }>): boolean {
  const asked = path.findLast((message) => message.role === "user" && message.kind === "text");
  return Boolean(asked) && !asked!.sender && !asked!.peerAsk;
}

export type BotMemoryResult = MemoryUpdateResult | { ok: true; forgotten: string[]; aboutMe: string[] };

function updateTopic(layer: string, topic: unknown, update: MemoryUpdate, source: string): MemoryUpdateResult {
  const invalid = (error: string): MemoryUpdateResult => ({ ok: false, code: "invalid", error });
  if (typeof topic !== "string" || !isMemoryTopicName(topic) || /^(?:archive\.md$|(?:con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³]) *\.)/iu.test(topic)) {
    return invalid("Use a topic filename such as project.md, without folders or reserved names.");
  }
  const root = workspaceDir(layer), folder = join(root, "memory"), file = join(folder, topic);
  for (const path of [root, folder, file]) {
    const stat = lstatSync(path, { throwIfNoEntry: false });
    if (stat && (stat.isSymbolicLink() || (path === file ? !stat.isFile() || stat.nlink > 1 : !stat.isDirectory()))) return invalid("Memory paths cannot be links or special files.");
  }
  const current = lstatSync(file, { throwIfNoEntry: false }) ? readMemoryText(file) : "";
  const header = /^(?:\s*\r?\n|#{1,6}[ \t]+[^\r\n]*\r?\n)*---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u.exec(current)?.[0] ?? "";
  const result = editMemoryText(current.slice(header.length), update, { source });
  if (!result.ok) return result;
  const next = current ? header + result.next : mergeTopicText(null, { title: topic.slice(0, -3), aliases: [], lines: [result.next.trimEnd()] });
  if (Buffer.byteLength(next) > MEMORY_FILE_MAX_BYTES) return invalid("Topic is full. Shorten it before retrying.");
  writeMemoryTopic(layer, topic, next);
  return { ok: true, truncated: false, entry: result.entry, moved: [] };
}

export function botMemoryUpdate(
  layer: string,
  body: { action?: unknown; text?: unknown; oldText?: unknown; until?: unknown; scope?: unknown; topic?: unknown },
  opts: { source: string; aboutMe: Pick<AboutMe, "forget"> | null; bot?: MemoryProfile },
): BotMemoryResult {
  if (body.scope !== undefined) return { ok: false, code: "invalid", error: "memory_update saves only this Bot. For an explicit request to share with all Bots, use propose_team_memory." };
  if (body.action === "forget") {
    if (body.topic !== undefined) return { ok: false, code: "invalid", error: "forget applies across notes. For one topic use remove." };
    const passage = typeof body.oldText === "string" ? body.oldText : "";
    const mentions = passageMatcher(passage);
    if (!mentions) return { ok: false, code: "invalid", error: "forget needs old_text: a few words that name what to forget, at least three letters." };
    const forgotten = forgetInNotes(layer, mentions);
    if (!opts.aboutMe) return { ok: true, forgotten, aboutMe: [] };
    const aboutMe = opts.aboutMe.forget(layer, mentions);
    rememberForgotten(passage, mentions);
    return { ok: true, forgotten, aboutMe };
  }
  if (body.action !== "remove" && typeof body.text === "string" && memoryFilter(opts.bot, "write")(body.text)) {
    return { ok: false, code: "invalid", error: "Already in Bot setup or a transient operation record. Read current settings and connection status when needed. Only save new, durable knowledge." };
  }
  const update = { action: body.action, text: body.text, oldText: body.oldText, ...(body.until !== undefined ? { until: body.until } : {}) } as MemoryUpdate;
  const result = body.topic === undefined ? updateMemory(layer, update, { source: opts.source }) : updateTopic(layer, body.topic, update, opts.source);
  // Restore a fact only once it was saved: rejected arguments, a stale old_text,
  // or a failed file write must keep the person's forget request in force.
  if ((body.action === "append" || body.action === "supersede") && result.ok && typeof body.text === "string") clearForgotten(body.text);
  return result;
}
