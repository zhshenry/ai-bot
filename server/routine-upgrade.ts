import { isDeepStrictEqual } from "node:util";
import { randomUUID } from "node:crypto";
import { nextOccurrence } from "./routine-schedules.ts";
import { CATCH_UP_MS, planOccurrence } from "./routine-catch-up.ts";
import { routineDiff, updatedDefinition } from "./routine-change.ts";
import type { WireMessage } from "../shared/wire.ts";
import type { DecisionRow } from "./decision-log.ts";
import { localUpgrades } from "./local-upgrades.ts";
import { routineFingerprint, type createCloudRoutineAuthors } from "./cloud-lending.ts";
import { approvalShape, createdShape } from "./cloud-routine-level.ts";
import { asSchedule, routineSnapshot } from "./routine-requests.ts";
import { routineRequestCardDataSchema } from "./routine-request-schemas.ts";
import type { Routine, RoutineManager, RoutineRun } from "./routines.ts";

export function verifiedCreation(task: Routine, lines: readonly WireMessage[]) {
  if (!task.sourceThreadId || task.createdAt !== task.updatedAt) return false;
  return lines.some(line => {
    const card = line.card, request = card?.routineRequest;
    if (line.role !== "bot" || line.from || line.automation || !card || card.autoApplied || card.expired || card.stopped ||
      card.answered !== "allow" || card.answeredBy?.kind !== "loopback" || !request || request.batch || card.dismissed ||
      (request.undo && request.undo.appliedUpdatedAt !== task.updatedAt) ||
      request.version !== 1 || request.requestId !== card.requestId || !request.appliedAt || request.resultId !== task.id ||
      request.threadId !== task.sourceThreadId || request.botId !== task.botId || request.operation?.action !== "create" ||
      request.operation.forBot || request.operation.routine?.appAction || request.operation.routine?.name !== task.name) return false;
    try { return approvalShape(task) === createdShape(line, asSchedule); }
    catch { return false; }
  });
}

const progressFile = /(?<![\w.-])(?:[\w.-]+[-_.])?(?:(?:state|checkpoint|watermark|cursor|dedup)\.json|alerts\.jsonl)\b/giu;

export function legacyProgress(text: string) {
  if (!/上次|水位|去重|last_commit_sha|checked_at|last_seen_id|deduplication|watermark/iu.test(text) ||
      !/状态文件|进度文件|巡检|值守|state file|checkpoint|computer_write_file/iu.test(text) ||
      /导出|发给我|交付|上传|附件|export|deliver|upload/iu.test(text)) return [];
  const files = [...new Set(text.match(progressFile))];
  if (files.filter(name => name.endsWith(".json")).length !== 1 || files.filter(name => name.endsWith(".jsonl")).length > 1) return [];
  const rest = text.replace(progressFile, "");
  return /\.(?:jsonl?|csv|txt|xlsx|md|pdf)\b/iu.test(rest) ? [] : files;
}

export function managedInstructions(text: string, files: string[], profile = false) {
  if (!files.length) return text;
  if (!files.some(file => text.includes(file))) return text;
  const rewritten = text.replace(/(?<![\w.\\/-])(?:[A-Za-z]:[\\/])?[\w.\\/-]*\.jsonl?\b/giu, path => {
    const name = path.split(/[\\/]/u).at(-1)!;
    return !files.includes(name) ? path : name.endsWith(".jsonl") ? "routine_log_append" : "routine_state_read / routine_state_update";
  });
  if (profile) return rewritten;
  return rewritten.replace(/状态文件|进度文件/gu, "系统托管的任务进度")
    .replace(/computer_read_file/gu, "routine_state_read").replace(/computer_write_file/gu, "routine_state_update");
}

type Batch = ReturnType<typeof localUpgrades.routinesV1>;
type Authors = ReturnType<typeof createCloudRoutineAuthors>;
const eligible = (task: Routine) => task.runOn === "maus" && task.target === "bot" && !task.checks && !task.appAction &&
  ["cron", "daily", "interval"].includes(task.schedule.type);

function verifiedUpdates(task: Routine, lines: readonly WireMessage[], decisions: readonly DecisionRow[], authors: Authors) {
  let revision = task.updatedAt;
  let expected = routineSnapshot(task);
  if (!expected || task.groupId) return false;
  for (let i = lines.length - 1; i >= 0; i--) {
    const line = lines[i], card = line.card, group = card?.routineRequest;
    if (line.role !== "bot" || line.from || line.automation || !card || !group || group.version !== 1 ||
        card.expired || card.stopped || card.undone || card.held || card.answered !== "allow" ||
        group.requestId !== card.requestId || group.botId !== task.botId || group.threadId !== task.sourceThreadId || !group.appliedAt) continue;
    const entries = group.batch ?? [{ request: group, detail: card.subtitle, error: undefined, undone: false }];
    const item = entries.find(entry => entry.request.resultId === task.id && entry.request.undo?.appliedUpdatedAt === revision);
    if (!item) continue;
    const req = item.request, op = req.operation, before = req.undo?.before;
    if (item.error || item.undone || !routineRequestCardDataSchema.safeParse(req).success || !req.appliedAt ||
        req.botId !== task.botId || req.threadId !== task.sourceThreadId || op.action !== "update" || op.forBot ||
        op.routineId !== task.id || op.expectedUpdatedAt >= revision || op.expectedUpdatedAt < task.createdAt ||
        !before || before.target || before.groupId || before.appAction || before.runOn !== "maus" ||
        !isDeepStrictEqual(updatedDefinition(before, op.changes), expected)) return false;
    const after = expected;
    const zone = after.schedule.type === "cron" ? after.schedule.timeZone : Intl.DateTimeFormat().resolvedOptions().timeZone;
    if (!item.detail || !card.subtitle?.includes(item.detail) || ![false, true].some(zh => {
      const diff = routineDiff(before, after, zone, zh).text;
      return diff && item.detail?.endsWith("\n\n" + diff);
    })) return false;
    const approved = decisions.some(row => row.requestId === group.requestId && row.botId === task.botId &&
      row.threadId === task.sourceThreadId && row.tool === "manage_routine" && row.summary === card.subtitle &&
      (card.autoApplied ? row.source === "auto-review" && row.decision === "auto-approved"
        : group.reviewRequired && card.answeredBy?.kind === "loopback" && row.source === "user" && row.decision === "user-approved"));
    if (!approved) return false;
    if (authors.authored(task.id, { ...task, prompt: before.instructions, schedule: before.schedule })) return true;
    expected = before;
    revision = op.expectedUpdatedAt;
  }
  return false;
}

export class RoutineUpgrade {
  private readonly singleRuns = new Map<string, { taskId: string; fingerprint: string }>();
  private batch?: Batch;
  private entries = new Map<string, Batch["data"]["tasks"][number]>();
  private busy = new Set<string>();
  private readonly deferredUpdates = new Set<string>();
  private readonly file: string;
  private readonly authors: Authors;
  private readonly auto: (id: string) => boolean;
  private readonly history: (id: string, thread: string) => readonly WireMessage[];
  private readonly decisions: (from: number) => readonly DecisionRow[];
  constructor(file: string, authors: Authors, auto: (id: string) => boolean, history: (id: string, thread: string) => readonly WireMessage[],
    decisions: (from: number) => readonly DecisionRow[] = () => []) {
    this.file = file;
    this.authors = authors;
    this.auto = auto;
    this.history = history;
    this.decisions = decisions;
  }

  start(manager: RoutineManager) {
    if (manager.schedulerState().unreadable) return;
    this.repairUpdates(manager);
    try {
      this.batch = localUpgrades.routinesV1(this.file, () => ({
        version: 1,
        tasks: manager.listRoutines().filter(eligible)
          .filter(task => (this.auto(task.botId) && !this.authors.authored(task.id, task)) || legacyProgress(task.prompt).length)
          .map(task => ({ id: task.id, fingerprint: routineFingerprint(task), deferred: true })),
      }), console.error);
      this.entries = new Map(this.batch.data.tasks.map(row => [row.id, row]));
      this.busy.clear();
      if (this.batch.pending.size) this.settle(manager, this.batch);
    } catch { console.error("Could not finish the local task upgrade. Existing permissions still apply."); }
  }

  private repairUpdates(manager: RoutineManager, id?: string) {
    if (!this.authors.readable) return;
    let decisions: readonly DecisionRow[] | undefined;
    const tasks = manager.listRoutines().filter(task => (!id || task.id === id) && eligible(task) && this.authors.recorded(task.id) &&
      !this.authors.writer(task.id) && !this.authors.authored(task.id, task));
    if (!tasks.length) return;
    const since = Math.min(...tasks.map(task => task.createdAt));
    const active = new Set(manager.listRuns().filter(run => ["queued", "running", "waiting"].includes(run.status)).map(run => run.routineId));
    for (const task of tasks) {
      if (!task.sourceThreadId) continue;
      if (active.has(task.id)) { this.deferredUpdates.add(task.id); continue; }
      try {
        if (verifiedUpdates(task, this.history(task.botId, task.sourceThreadId), decisions ??= this.decisions(since), this.authors)) {
          this.authors.record(task.id, task);
        }
      } catch { console.error("Could not verify the saved routine update. Review the task before running it."); }
    }
  }

  private settle(manager: RoutineManager, batch: Batch) {
    this.busy = new Set(manager.listRuns()
      .filter(run => batch.pending.has(run.routineId) && ["queued", "running", "waiting"].includes(run.status))
      .map(run => run.routineId));
    const tasks = new Map(manager.listRoutines().map(task => [task.id, task]));
    for (const id of batch.pending) {
      if (this.busy.has(id)) continue;
      batch.attempt(id, () => {
        const task = tasks.get(id);
        if (!task || !eligible(task) || this.entries.get(id)?.fingerprint !== routineFingerprint(task)) {
          this.entries.delete(id);
          return true;
        }
        if (this.authors.readable && !this.authors.recorded(id) && !this.authors.writer(id) && task.sourceThreadId &&
            task.createdAt === task.updatedAt && verifiedCreation(task, this.history(task.botId, task.sourceThreadId))) {
          this.authors.record(id, task);
        }
        return true;
      });
    }
    batch.data.tasks = [...this.entries.values()];
    batch.flush();
  }

  finished(manager: RoutineManager, id: string, runId?: string) {
    if (runId) this.singleRuns.delete(runId);
    if (this.deferredUpdates.delete(id)) this.repairUpdates(manager, id);
    if (this.batch?.pending.has(id)) this.settle(manager, this.batch);
  }

  status(task: Routine, manager: RoutineManager) {
    const row = this.entries.get(task.id);
    if (this.busy.has(task.id) || !eligible(task)) return;
    const unchanged = row && row.fingerprint === routineFingerprint(task);
    const files = unchanged ? legacyProgress(task.prompt) : [];
    const approval = this.auto(task.botId) && !this.authors.authored(task.id, task);
    if (!unchanged && !approval) return;
    const progress = files.length > 0 && !manager.checkpoints.get(task);
    return { approval, progress, files };
  }

  instructions(task: Routine, manager: RoutineManager) {
    return managedInstructions(task.prompt, this.status(task, manager)?.files ?? []);
  }

  blocked(task: Routine, manager: RoutineManager) {
    const status = this.status(task, manager);
    return Boolean(status?.approval || status?.progress);
  }

  schedulable(task: Routine, manager: RoutineManager, now: number) {
    const status = this.status(task, manager);
    if (status?.progress) return false;
    const pending = task.authorizationRequest;
    return !status?.approval || pending?.trigger !== "schedule" || !this.matches(task, pending)
      || (pending.retryAt ?? Infinity) <= now;
  }

  retryAt(tasks: readonly Routine[], now: number) {
    let next: number | null = null;
    for (const task of tasks) {
      const at = task.authorizationRequest?.retryAt;
      if (task.enabled && at && at > now && (!next || at < next)) next = at;
    }
    return next;
  }

  private matches(task: Routine, pending: NonNullable<Routine["authorizationRequest"]>) {
    return pending.fingerprint === routineFingerprint(task) && pending.updatedAt === task.updatedAt;
  }

  beforeRun(task: Routine, manager: RoutineManager, trigger: "schedule" | "manual", now: number, threadId?: string) {
    const status = this.status(task, manager);
    if (status?.progress) return false;
    if (!status?.approval) return true;
    if (this.authors.recorded(task.id)) this.repairUpdates(manager, task.id);
    else if (task.createdAt === task.updatedAt && task.sourceThreadId && this.authors.readable && !this.authors.writer(task.id)) {
      try {
        if (verifiedCreation(task, this.history(task.botId, task.sourceThreadId))) this.authors.record(task.id, task);
      } catch { console.error("Could not verify the saved task creation."); }
    }
    const previous = task.authorizationRequest;
    if (this.authors.authored(task.id, task)) {
      manager.adopt(() => { delete task.authorizationRequest; return [task]; });
      return true;
    }
    if (previous && this.matches(task, previous) && (trigger === "manual" && now - previous.at <= CATCH_UP_MS ||
        trigger === "schedule" && previous.trigger === "schedule" && (previous.retryAt ?? Infinity) > now)) return false;
    const scheduled = trigger === "schedule";
    const at = scheduled ? planOccurrence(task, now, false, true).scheduledFor : now;
    const retryAt = scheduled ? nextOccurrence(task.schedule, Math.max(now, at)) : null;
    manager.adopt(() => {
      task.authorizationRequest = { id: randomUUID(), trigger, at, threadId, updatedAt: task.updatedAt,
        fingerprint: routineFingerprint(task), ...(retryAt !== null ? { retryAt } : {}) };
      return [task];
    });
    return false;
  }

  answerable(task: Routine, manager: RoutineManager, id: string) {
    const pending = task.authorizationRequest;
    if (!pending || pending.id !== id || !this.matches(task, pending) || !Number.isFinite(pending.at) ||
      (pending.trigger !== "schedule" && pending.trigger !== "manual")) return;
    const status = this.status(task, manager);
    if (!status?.approval || status.progress || manager.listRuns().some(r => r.routineId === task.id &&
      ["queued", "running", "waiting"].includes(r.status))) return;
    if (pending.trigger === "schedule" && (!task.enabled || task.nextRunAt === null)) return;
    return pending;
  }

  remember(task: Routine) {
    if (!this.authors.readable || this.authors.writer(task.id)) throw new Error("Cannot save local task authorization.");
    this.authors.record(task.id, task);
  }

  allowOnce(run: RoutineRun, task: Routine) {
    this.singleRuns.set(run.id, { taskId: task.id, fingerprint: routineFingerprint(task) });
  }

  allowedOnce(run: RoutineRun, task: Routine) {
    const saved = this.singleRuns.get(run.id);
    return saved?.taskId === task.id && run.routineId === task.id && saved.fingerprint === routineFingerprint(task);
  }

  list(manager: RoutineManager, visible: (task: Routine) => boolean) {
    return manager.listRoutines().filter(visible).flatMap(task => {
      const status = this.status(task, manager);
      return status ? [{ id: task.id, name: task.name, updatedAt: task.updatedAt, ...status }] : [];
    });
  }
}
