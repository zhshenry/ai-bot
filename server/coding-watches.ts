import { createHash } from "node:crypto";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "./atomic.ts";

export interface WatchTarget {
  botId: string;
  threadId: string;
  application: string;
  sessionId?: string;
}

export interface WatchReading {
  identity: string;
  state: "running" | "waiting" | "completed" | "failed" | "stopped" | "unknown" | "idle";
  sessionIds?: string[];
}

type Event = "completed" | "failed" | "stopped" | "unverified" | "discovered" | "expired";
interface Options {
  file: string;
  read(target: WatchTarget, signal: AbortSignal): Promise<WatchReading | null>;
  deliver(target: WatchTarget, event: Event, count?: number): void;
}

const targetSchema = z.object({
  botId: z.string().min(1), threadId: z.string().min(1), application: z.string().min(1), sessionId: z.string().optional(),
});
const digest = z.string().regex(/^[0-9a-f]{64}$/);
const saved = z.strictObject({
  target: targetSchema, identity: digest, expires: z.int().positive(), seen: z.array(digest).optional(),
}).refine(row => Boolean(row.target.sessionId) === (row.seen === undefined));
type Saved = z.infer<typeof saved>;
interface Watch {
  target: WatchTarget;
  row?: Saved;
  initial?: Promise<WatchReading | null>;
  waiters: number;
  timer?: ReturnType<typeof setTimeout>;
  controller?: AbortController;
  backoff?: number;
}

const day = 86_400_000;
const hash = (value: string) => createHash("sha256").update(value).digest("hex");
const key = (target: WatchTarget) => JSON.stringify([target.botId, target.threadId, target.application, target.sessionId || null]);
const complete = (ids: string[] | undefined): ids is string[] =>
  Array.isArray(ids) && ids.every(id => typeof id === "string" && id.trim().length > 0);

export function createCodingWatches({ file, read, deliver }: Options) {
  const watches = new Map<string, Watch>();
  let disposed = false;
  const current = (watch: Watch) => watches.get(key(watch.target)) === watch;

  function persist() {
    try {
      mkdirSync(dirname(file), { recursive: true });
      const entries = [...watches.values()].flatMap(watch => watch.row ? [watch.row] : []);
      writeFileAtomic(file, JSON.stringify({ version: 1, entries }), { mode: 0o600 });
      return true;
    } catch { return false; }
  }

  function remove(watch: Watch) {
    watches.delete(key(watch.target));
    clearTimeout(watch.timer);
    watch.controller?.abort();
  }

  function finish(watch: Watch, event?: Event) {
    remove(watch);
    if (watch.row && !persist()) return false;
    if (event) deliver(watch.target, event);
    return true;
  }

  async function observe(watch: Watch) {
    const controller = watch.controller = new AbortController();
    const { signal } = controller;
    const deadline = setTimeout(() => controller.abort(), 8000);
    deadline.unref();
    try {
      const abort = new Promise<never>((_, reject) => signal.addEventListener("abort", () => reject(signal.reason), { once: true }));
      return await Promise.race([read({ ...watch.target }, signal), abort]);
    } finally {
      clearTimeout(deadline);
      watch.controller = undefined;
    }
  }

  function schedule(watch: Watch, delay: number) {
    const remaining = watch.row!.expires - Date.now();
    watch.timer = setTimeout(() => {
      void poll(watch).catch(() => {
        if (!current(watch)) return;
        if (Date.now() >= watch.row!.expires) {
          finish(watch);
          return;
        }
        watch.backoff = Math.min(300_000, (watch.backoff ?? 15_000) * 2);
        schedule(watch, watch.backoff);
      });
    }, Math.max(0, Math.min(delay, remaining)));
    watch.timer.unref();
  }

  async function poll(watch: Watch) {
    const row = watch.row!;
    const value = await observe(watch);
    if (!current(watch)) return;
    if (!value) return finish(watch);
    const same = hash(value.identity) === row.identity;
    if (Date.now() >= row.expires) return finish(watch, same ? "expired" : undefined);
    if (!same) return finish(watch, "unverified");
    if (row.seen) {
      if (!complete(value.sessionIds)) throw new Error("Incomplete session list");
      const seen = new Set(row.seen);
      for (const id of value.sessionIds) seen.add(hash(id));
      const count = seen.size - row.seen.length;
      if (count > 0) {
        watch.row = { ...row, seen: [...seen] };
        if (!persist()) { watch.row = row; throw new Error("Could not save session discovery"); }
        deliver({ ...row.target }, "discovered", count);
      }
      if (!current(watch)) return;
    } else {
      switch (value.state) {
        case "completed": case "failed": case "stopped": return finish(watch, value.state);
        case "running": case "waiting": break;
        default: return finish(watch, "unverified");
      }
    }
    watch.backoff = undefined;
    schedule(watch, !row.seen && value.state === "running" ? 15_000 : 60_000);
  }

  async function start(input: WatchTarget, expectedIdentity?: string) {
    const parsed = targetSchema.safeParse(input);
    if (disposed || !parsed.success) return false;
    const target = parsed.data;
    if (!target.sessionId) delete target.sessionId;
    const id = key(target);
    const matches = (identity: string) => expectedIdentity === undefined || hash(expectedIdentity) === identity;
    let watch = watches.get(id);
    if (watch?.row) return matches(watch.row.identity);
    if (!watch) {
      watch = { target, waiters: 0 };
      watches.set(id, watch);
      watch.initial = observe(watch).catch(() => null);
    }
    watch.waiters++;
    try {
      const value = await watch.initial;
      if (!current(watch) || !value?.identity.trim()) return false;
      const identity = hash(value.identity);
      if (!matches(identity)) return false;
      if (watch.row) return true;
      let seen: string[] | undefined;
      if (target.sessionId) {
        if (value.state !== "running" && value.state !== "waiting") return false;
      } else {
        if (!complete(value.sessionIds)) return false;
        seen = [...new Set(value.sessionIds.map(hash))];
      }
      watch.row = { target, identity, expires: Date.now() + day, seen };
      if (!persist()) { watch.row = undefined; return false; }
      schedule(watch, target.sessionId && value.state === "running" ? 15_000 : 60_000);
      return true;
    } finally {
      watch.waiters--;
      if (watch.waiters === 0) {
        watch.initial = undefined;
        if (!watch.row && current(watch)) remove(watch);
      }
    }
  }

  function cancel(target: WatchTarget) {
    const watch = watches.get(key(target));
    if (!watch) return false;
    return finish(watch);
  }

  function invalidate(application: string) {
    let changed = false;
    for (const watch of watches.values()) {
      if (watch.target.application !== application) continue;
      changed ||= !!watch.row;
      remove(watch);
    }
    if (changed) persist();
  }

  function dispose() {
    disposed = true;
    for (const watch of watches.values()) remove(watch);
  }

  try {
    const stored = z.strictObject({ version: z.literal(1), entries: z.array(saved) }).parse(JSON.parse(readFileSync(file, "utf8")));
    for (const row of stored.entries) {
      const id = key(row.target);
      if (row.expires <= Date.now() || row.expires > Date.now() + day || watches.has(id)) continue;
      const watch = { target: row.target, row, waiters: 0 };
      watches.set(id, watch);
      schedule(watch, 2000);
    }
    if (stored.entries.length !== watches.size) persist();
  } catch { /* Missing or invalid state must not start new watches. */ }

  return { start, cancel, has: (target: WatchTarget) => !!watches.get(key(target))?.row, dispose, invalidate };
}
