import { createHash, randomUUID } from "node:crypto";
import { z } from "zod";
import type { Routine, RoutineRun } from "./routines.ts";

const MAX_STATE = 32_768, MAX_LOG = 131_072, MAX_ENTRIES = 500;
const object = z.record(z.string(), z.unknown());
const row = z.object({ key: z.string().trim().min(1).max(160), data: object });
const welinkHeads = z.record(z.string().regex(/^[a-f0-9]{64}$/), z.array(z.object({
  id: z.string().regex(/^\d+$/).max(128), version: z.string().min(1).max(128),
})).max(3));
export type WelinkHeads = z.infer<typeof welinkHeads>;
const snapshot = z.object({
  routineId: z.string(), botId: z.string(), revision: z.string(), updatedAt: z.number(),
  state: object, log: z.array(row).max(MAX_ENTRIES),
  welink: welinkHeads.optional(),
});
export type RoutineSnapshot = z.infer<typeof snapshot>;
type Draft = { base: string | null; value: RoutineSnapshot; dirty: boolean; invalid?: boolean };
const bytes = (value: unknown) => Buffer.byteLength(JSON.stringify(value));
const parse = (raw: string) => object.parse(JSON.parse(raw));
export function parseRoutineProgress(raw: string) {
  const state = parse(raw);
  if (bytes(state) > MAX_STATE) throw new Error("State exceeds 32 KiB.");
  return state;
}
const entry = z.object({ entry_json: z.string(), key: row.shape.key }).strict();
const update = z.object({ state_json: z.string() }).strict();
const change = z.discriminatedUnion("action", [
  z.object({ action: z.literal("reset"), revision: z.string() }).strict(),
  z.object({ action: z.literal("import"), revision: z.null(), state: z.string(), alerts: z.string() }).strict(),
]);

export function supportsRoutineState(run: RoutineRun, routine: Routine | undefined) {
  return !!routine && routine.id === run.routineId && routine.target === "bot" && run.target === "bot" && routine.botId === run.botId
    && !routine.appAction && !routine.checks && !run.eventSource && !run.checkKey && !run.appAction
    && ["schedule", "manual", "startup"].includes(run.triggerSource ?? "") && run.prompt === routine.prompt;
}

export class RoutineStates {
  private readonly saved = new Map<string, RoutineSnapshot>();
  private readonly drafts = new Map<string, Draft>();
  private readonly persist: () => void;
  constructor(persist: () => void) { this.persist = persist; }

  load(rows: RoutineSnapshot[]) {
    this.saved.clear();
    this.drafts.clear();
    for (const item of rows) this.saved.set(item.routineId, item);
  }

  rows(routines: Routine[]) {
    const items = routines.flatMap(routine => this.get(routine) ?? []);
    return items.length ? items : undefined;
  }

  get(routine: Pick<Routine, "id" | "botId">) {
    const item = this.saved.get(routine.id);
    return item?.botId === routine.botId ? item : undefined;
  }

  private replace(id: string, next?: RoutineSnapshot) {
    const before = this.saved.get(id);
    if (next) this.saved.set(id, next);
    else this.saved.delete(id);
    try { this.persist(); }
    catch (error) {
      if (before) this.saved.set(id, before);
      else this.saved.delete(id);
      throw error;
    }
  }

  edit(routine: Routine, input: unknown) {
    const body = change.parse(input);
    if ((this.get(routine)?.revision ?? null) !== body.revision) throw new Error("State changed. Refresh first.");
    if (body.action === "reset") return this.replace(routine.id);
    const state = parse(body.state.replace(/^\uFEFF/u, ""));
    const log = body.alerts.replace(/^\uFEFF/u, "").split(/\r?\n/u).filter(line => line.trim()).map(line => {
      const data = parse(line);
      const key = data.key ?? data.id;
      return row.parse({ key: typeof key === "string" || typeof key === "number" ? String(key) : createHash("sha256").update(line).digest("hex"), data });
    });
    if (bytes(state) > MAX_STATE || bytes(log) > MAX_LOG || log.length > MAX_ENTRIES) throw new Error("Import exceeds routine storage limits.");
    this.replace(routine.id, { routineId: routine.id, botId: routine.botId, revision: randomUUID(), updatedAt: Date.now(), state, log });
  }

  welinkProgress(run: RoutineRun) {
    return {
      read: () => {
        this.call(run, "routine_state_read", {});
        return this.drafts.get(run.id)!.value.welink ?? {};
      },
      stage: (updates: WelinkHeads) => {
        const draft = this.drafts.get(run.id);
        if (!draft || draft.invalid) return false;
        const merged = { ...draft.value.welink, ...updates };
        if (bytes(merged) > MAX_STATE || !welinkHeads.safeParse(merged).success) return false;
        draft.value.welink = merged;
        draft.dirty = true;
        return true;
      },
    };
  }

  call(run: RoutineRun, tool: string, args: unknown) {
    const saved = this.get({ id: run.routineId, botId: run.botId });
    let draft = this.drafts.get(run.id);
    if (tool === "routine_state_read") {
      z.object({}).strict().parse(args);
      if (!draft) {
        draft = { base: saved?.revision ?? null, dirty: false, value: {
          routineId: run.routineId, botId: run.botId, revision: randomUUID(), updatedAt: 0,
          state: saved?.state ?? {}, log: [...(saved?.log ?? [])],
          ...(saved?.welink && { welink: saved.welink }),
        } };
        this.drafts.set(run.id, draft);
      }
      const { state, log } = draft.value;
      return { initialized: !!saved || draft.dirty, state, keys: log.map(item => item.key), recent: log.slice(-5) };
    }
    if (!draft) throw new Error("Call routine_state_read first.");
    if (draft.invalid) throw new Error("Invalid change. Retry in a fresh run.");
    try {
      if (tool === "routine_state_update") {
        draft.value.state = parseRoutineProgress(update.parse(args).state_json);
      } else if (tool === "routine_log_append") {
        const { key, entry_json } = entry.parse(args);
        const log = draft.value.log;
        if (log.some(item => item.key === key)) return { duplicate: true };
        const data = parse(entry_json);
        if (bytes(data) > 8192) throw new Error("Log entry exceeds 8 KiB.");
        log.push({ key, data });
        while (log.length > MAX_ENTRIES || bytes(log) > MAX_LOG) log.shift();
      } else throw new Error("Unknown routine tool.");
      draft.dirty = true;
      return { staged: true };
    } catch (error) {
      draft.invalid = true;
      throw error;
    }
  }

  forget(routineId: string) { this.saved.delete(routineId); }

  seed(routine: Routine, raw: string) {
    if (!routine.botId || routine.target !== "bot" || routine.appAction || routine.checks || routine.runOn !== "maus" || this.saved.has(routine.id)) {
      throw new Error("Initial progress requires a new local Bot task.");
    }
    this.saved.set(routine.id, { routineId: routine.id, botId: routine.botId, revision: randomUUID(), updatedAt: routine.createdAt,
      state: parseRoutineProgress(raw), log: [] });
  }

  discard(id: string) { this.drafts.delete(id); }

  finish(run: RoutineRun, routine: Routine | undefined) {
    const draft = this.drafts.get(run.id);
    this.discard(run.id);
    if (!draft || run.status !== "completed" || run.partial) return;
    if (draft.invalid) throw new Error("Invalid routine state.");
    if (!draft.dirty) return;
    if (!routine || !supportsRoutineState(run, routine) || (this.get(routine)?.revision ?? null) !== draft.base) throw new Error("Stale routine state.");
    // Persist the completed run and its checkpoint in the same atomic routines.json replacement.
    this.replace(run.routineId, { ...draft.value, updatedAt: Date.now() });
  }
}

export const routineSnapshots = z.array(snapshot);
