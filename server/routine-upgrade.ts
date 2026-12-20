import type { WireMessage } from "../shared/wire.ts";
import { localUpgrades } from "./local-upgrades.ts";
import { routineFingerprint, type createCloudRoutineAuthors } from "./cloud-lending.ts";
import { approvalShape, createdShape } from "./cloud-routine-level.ts";
import { asSchedule } from "./routine-requests.ts";
import type { Routine, RoutineManager } from "./routines.ts";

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

export class RoutineUpgrade {
  private batch?: Batch;
  private entries = new Map<string, Batch["data"]["tasks"][number]>();
  private busy = new Set<string>();
  private readonly file: string;
  private readonly authors: Authors;
  private readonly auto: (id: string) => boolean;
  private readonly history: (id: string, thread: string) => readonly WireMessage[];
  constructor(file: string, authors: Authors, auto: (id: string) => boolean, history: (id: string, thread: string) => readonly WireMessage[]) {
    this.file = file;
    this.authors = authors;
    this.auto = auto;
    this.history = history;
  }

  start(manager: RoutineManager) {
    if (manager.schedulerState().unreadable) return;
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

  finished(manager: RoutineManager, id: string) {
    if (this.batch?.pending.has(id)) this.settle(manager, this.batch);
  }

  status(task: Routine, manager: RoutineManager) {
    const row = this.entries.get(task.id);
    if (!row || this.busy.has(task.id) || !eligible(task)) return;
    const unchanged = row.fingerprint === routineFingerprint(task);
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

  list(manager: RoutineManager, visible: (task: Routine) => boolean) {
    return manager.listRoutines().filter(visible).flatMap(task => {
      const status = this.status(task, manager);
      return status ? [{ id: task.id, name: task.name, updatedAt: task.updatedAt, ...status }] : [];
    });
  }
}
