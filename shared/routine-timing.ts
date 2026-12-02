export type RoutineTiming =
  | { type: "exact" }
  | { type: "flexible"; earlyMinutes: number; lateMinutes: number };

export const ROUTINE_MIN_GAP_MS = 5 * 60_000;

export function defaultRoutineTiming(once: boolean): RoutineTiming {
  return once ? { type: "exact" } : { type: "flexible", earlyMinutes: 15, lateMinutes: 15 };
}

export function cleanRoutineTiming(value: unknown): RoutineTiming | undefined {
  if (value === undefined) return undefined;
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error("Choose exact or flexible timing");
  const timing = value as Record<string, unknown>;
  if (timing.type === "exact" && Object.keys(timing).every(key => key === "type")) return { type: "exact" };
  if (timing.type !== "flexible" || Object.keys(timing).some(key => !["type", "earlyMinutes", "lateMinutes"].includes(key))
    || ![timing.earlyMinutes, timing.lateMinutes].every(minutes => Number.isInteger(minutes) && Number(minutes) >= 0 && Number(minutes) <= 1_440)) {
    throw new Error("Flexible timing needs earlyMinutes and lateMinutes from 0 to 1440");
  }
  return { type: "flexible", earlyMinutes: Number(timing.earlyMinutes), lateMinutes: Number(timing.lateMinutes) };
}

export function routineDispatchAt(
  routine: { id?: string; nextRunAt: number | null; createdAt?: number; timing?: RoutineTiming },
  runs: readonly { routineId?: string; startedAt?: number; manual?: boolean; triggerSource?: string }[] = [],
  now?: number,
): number | null {
  if (routine.nextRunAt === null) return null;
  let due = routine.nextRunAt;
  if (routine.timing?.type === "flexible") {
    let hash = 2166136261;
    for (const char of `${routine.id}:${due}`) hash = Math.imul(hash ^ char.charCodeAt(0), 16777619) >>> 0;
    const { earlyMinutes, lateMinutes } = routine.timing;
    due += (hash % (earlyMinutes + lateMinutes + 1) - earlyMinutes) * 60_000;
    due = Math.max(due, routine.createdAt ?? -Infinity);
  }
  for (const run of runs) {
    if (routine.id && run.routineId === routine.id && run.startedAt !== undefined && (now === undefined || run.startedAt <= now)
      && (run.triggerSource ?? (run.manual ? "manual" : "schedule")) === "schedule") due = Math.max(due, run.startedAt + ROUTINE_MIN_GAP_MS);
  }
  return due;
}
