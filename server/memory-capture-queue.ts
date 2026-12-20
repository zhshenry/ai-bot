import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { DATA_DIR } from "./config.ts";
import type { CaptureBatch, CaptureTurn } from "./memory-capture.ts";

export const MAX_PENDING_THREADS = 50;
const MAX_PER_THREAD = 48;
const path = join(DATA_DIR, "memory-capture-pending.json");
const id = z.string().min(1).max(512);
const saved = z.object({
  botId: id, threadId: id, turnIds: z.array(id),
  sources: z.array(z.object({ sourceId: id, turnId: id.optional() })).optional(),
});
type Saved = z.infer<typeof saved>;
type Ref = Pick<CaptureTurn, "sourceId" | "turnId">;

function load(): Saved[] {
  try {
    const { batches } = JSON.parse(readFileSync(path, "utf8"));
    if (Array.isArray(batches)) return batches.slice(-MAX_PENDING_THREADS).flatMap(row => {
      const parsed = saved.safeParse(row);
      return parsed.success ? [parsed.data] : [];
    });
  } catch {
    return [];
  }
  return [];
}

export function captureKey(threadId: string, ref: Ref) {
  return JSON.stringify([threadId, ref.sourceId, ref.sourceId ? undefined : ref.turnId]);
}

export function captureQueue(log: (line: string) => void) {
  const waiting = new Map<string, { botId: string; threadId: string; refs: Map<string, Ref> }>();
  let active = new WeakSet<Ref>();
  let retried = new WeakSet<Ref>();
  function put(botId: string, threadId: string, ref: Ref) {
    const key = JSON.stringify([botId, threadId]);
    const group = waiting.get(key) ?? { botId, threadId, refs: new Map<string, Ref>() };
    const existing = group.refs.get(captureKey(threadId, ref));
    if (existing) return existing;
    group.refs.set(captureKey(threadId, ref), ref);
    waiting.delete(key);
    waiting.set(key, group);
    if (group.refs.size > MAX_PER_THREAD) group.refs.delete(group.refs.keys().next().value!);
    if (waiting.size > MAX_PENDING_THREADS) waiting.delete(waiting.keys().next().value!);
    return ref;
  }
  for (const { botId, threadId, turnIds, sources } of load()) {
    for (const turnId of turnIds.slice(-MAX_PER_THREAD)) put(botId, threadId, { turnId });
    for (const ref of sources?.slice(-MAX_PER_THREAD) ?? []) put(botId, threadId, ref);
  }

  function save() {
    const batches: Saved[] = [];
    for (const { botId, threadId, refs } of waiting.values()) {
      const batch: Saved = { botId, threadId, turnIds: [] };
      for (const { sourceId, turnId } of refs.values()) {
        if (sourceId) (batch.sources ??= []).push({ sourceId, turnId });
        else if (turnId) batch.turnIds.push(turnId);
      }
      batches.push(batch);
    }
    try {
      if (!batches.length) rmSync(path, { force: true });
      else {
        mkdirSync(DATA_DIR, { recursive: true, mode: 0o700 });
        writeFileAtomic(path, JSON.stringify({ batches }) + "\n", { mode: 0o600 });
      }
    } catch {
      log("memory upkeep: could not persist pending capture identifiers");
    }
  }

  function remove(botId: string, threadId: string, turn: Ref, retry: boolean) {
    const key = JSON.stringify([botId, threadId]);
    const group = waiting.get(key);
    const ref = group?.refs.get(captureKey(threadId, turn)) ?? (turn.turnId ? group?.refs.get(captureKey(threadId, { turnId: turn.turnId })) : undefined);
    if (!group || !ref) return false;
    active.delete(ref);
    if (!retry) group.refs.delete(captureKey(threadId, ref));
    if (!group.refs.size) waiting.delete(key);
    return true;
  }

  return {
    add(botId: string, threadId: string, { sourceId, turnId }: Ref) {
      if (!sourceId && !turnId) return true;
      const ref = put(botId, threadId, { sourceId, turnId });
      if (active.has(ref)) return false;
      active.add(ref);
      save();
      return true;
    },
    restore(read: (botId: string, threadId: string, ref: Ref) => CaptureTurn | null, queue: (botId: string, threadId: string, turn: CaptureTurn) => void, only?: string) {
      let changed = false;
      for (const { botId, threadId, refs } of waiting.values()) {
        if (only && threadId !== only) continue;
        for (const ref of refs.values()) {
          if (active.has(ref) || retried.has(ref)) continue;
          const turn = read(botId, threadId, ref);
          if (turn && (turn.person.trim() || turn.bot.trim())) {
            active.add(ref);
            retried.add(ref);
            queue(botId, threadId, { ...turn, ...ref });
          } else {
            remove(botId, threadId, ref, false);
            changed = true;
          }
        }
      }
      if (changed) save();
    },
    finish(batches: readonly CaptureBatch[], retry = false) {
      let changed = false;
      for (const { botId, threadId, turns } of batches) {
        for (const turn of turns) if (remove(botId, threadId, turn, retry)) changed = true;
      }
      if (changed && !retry) save();
    },
    drop(botId: string) {
      for (const [key, group] of waiting) {
        if (group.botId !== botId) continue;
        for (const ref of group.refs.values()) active.delete(ref);
        waiting.delete(key);
      }
      save();
    },
    stop() {
      active = new WeakSet();
      retried = new WeakSet();
      save();
    },
  };
}
