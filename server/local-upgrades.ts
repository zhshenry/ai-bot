import { readFileSync } from "node:fs";
import { z } from "zod";
import { writeFileAtomic } from "./atomic.ts";

function defineUpgrade<T>(name: string, schema: z.ZodType<T>, unfinished: (data: T) => string[],
  checkpoint?: (data: T, pending: ReadonlySet<string>) => void) {
  return (path: string, create: () => T, log: (line: string) => void) => {
    const save = (data: T) => writeFileAtomic(path, JSON.stringify(data), { mode: 0o600 });
    let data: T;
    try {
      data = schema.parse(JSON.parse(readFileSync(path, "utf8")));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      data = schema.parse(create());
      save(data);
    }
    const pending = new Set(unfinished(data));
    let dirty = false;
    return {
      data,
      pending: pending as ReadonlySet<string>,
      attempt(id: string, process: () => boolean) {
        if (!pending.has(id)) return false;
        try {
          if (!process()) return false;
          pending.delete(id);
          dirty = true;
          return true;
        } catch (error) {
          log(`${name} deferred for ${id}: ${(error as Error).message}`);
          return false;
        }
      },
      flush() {
        if (!dirty || !checkpoint) return;
        checkpoint(data, pending);
        save(data);
        dirty = false;
      },
    };
  };
}

const task = z.object({ id: z.string(), fingerprint: z.string(), deferred: z.boolean() });

export const localUpgrades = {
  routinesV1: defineUpgrade("routine-upgrade-v1", z.object({ version: z.literal(1), tasks: z.array(task) }),
    data => data.tasks.filter(row => row.deferred).map(row => row.id),
    (data, pending) => { for (const row of data.tasks) row.deferred = pending.has(row.id); }),
  // Per-Bot receipts also hold the undo snapshots. They remain the durable completion records.
  memoryV1: defineUpgrade("private-cleanup-v1", z.object({ cutoff: z.number(), ids: z.array(z.string()) }), data => data.ids),
  memoryV2: defineUpgrade("private-cleanup-v2", z.object({ cutoff: z.number(), ids: z.array(z.string()) }), data => data.ids),
};
