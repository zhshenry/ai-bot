import { randomUUID } from "node:crypto";
import { realpathSync, statSync } from "node:fs";
import { isAbsolute } from "node:path";
import type { SendTurnInput, SteerOutcome } from "./contracts.ts";
import type { NativeCliApps } from "./native-cli-apps.ts";
import type { WatchTarget } from "./coding-watches.ts";
import { nativeApp } from "../shared/native-cli.ts";
import type { ApplicationReceipt } from "../shared/application-task.ts";
import { permitsManagedJob } from "./native-cli-control.ts";
import { delegatedStorageRefusal } from "./internal-storage-guard.ts";
import { redactSecretsInText } from "./redact.ts";

type State = "running" | "stopping" | "completed" | "failed" | "stopped" | "unverified";
type Command = { application: string; jobId?: string; action: string; message?: string };
type Start = { application: string; task: string; threadId?: string; projectPath?: string; model?: string; effort?: string;
  onReceipt?: (receipt: ApplicationReceipt) => void };
type Job = {
  id: string; target: WatchTarget; project: string; projectKey: string; valid(): boolean; abort: AbortController; state: State;
  codexSourceKey?: string;
  steer?: (text: string) => Promise<SteerOutcome>; next?: string; result?: string; reason?: string; acting?: boolean;
};
const running = (job: Job) => job.state === "running" || job.state === "stopping";
const uncertainAppend = { reason: "append-unverified", instruction: "The original session may have received the instruction. Check jobs and the original conversation. Do not resend." };
const receipt = (job: Job) => ({ jobId: job.id, application: job.target.application, sessionId: job.target.sessionId,
  project: job.project, status: job.state, queued: !!job.next, ...(job.reason === uncertainAppend.reason ? uncertainAppend : { reason: job.reason }) });
const reply = (value: unknown, ok = true) => ({ ok, text: JSON.stringify(value) });

export function createCodingJobs(options: {
  apps: NativeCliApps;
  parent(botId: string, threadId: string): SendTurnInput | undefined;
  deliver(target: WatchTarget, event: Exclude<State, "running" | "stopping">): void;
}) {
  const jobs = new Map<string, Job>();
  const available = (job: Job) => {
    const actions = ["jobs"];
    if (job.state !== "running" || job.acting || job.abort.signal.aborted) return { actions };
    actions.push("job_stop");
    if (job.target.sessionId && !job.reason && !job.next && (job.steer || options.apps.conversations)) {
      actions.push("job_append");
      return { actions, appendMode: job.steer ? "steer" : "queue-after-success" };
    }
    return { actions };
  };
  const view = (job: Job) => ({ ...receipt(job), ...available(job) });
  const allowed = (job: Job) => {
    const { botId, threadId, application } = job.target;
    const turn = options.parent(botId, threadId);
    return job.valid() && turn && !turn.guestConfined && permitsManagedJob(turn.toolScope, application) ? turn : undefined;
  };
  const discard = (job: Job) => {
    jobs.delete(job.id);
    job.next = job.result = undefined;
    if (running(job)) job.abort.abort();
  };
  const run = async (job: Job, input: Start) => {
    const { application } = job.target;
    const signal = job.abort.signal;
    const timer = setTimeout(() => { job.reason = "timeout"; job.abort.abort(); }, 24 * 3600_000);
    let final: "completed" | "failed" | "stopped" | "unverified" = "unverified";
    let submitted = false, archivedBeforeSend = false;
    try {
      let task = input.task;
      let resume = input.threadId;
      for (;;) {
        const turn = allowed(job);
        if (!turn || signal.aborted) break;
        const result = await options.apps.run(application, task, { ...turn, approvalMode: "ask",
          onCodexDispatch(stage) {
            if (stage === "submitted") submitted = true;
            if (stage === "archived" && input.threadId && !submitted) archivedBeforeSend = true;
            turn.onCodexDispatch?.(stage);
          },
          onNativeExecution(sessionId, steer) {
            if (signal.aborted || !running(job) || !allowed(job)) return;
            if (job.target.sessionId && job.target.sessionId !== sessionId) {
              job.reason = "session-changed";
              job.abort.abort();
              return;
            }
            if (!job.target.sessionId) {
              job.target.sessionId = sessionId;
              input.onReceipt?.({ status: "accepted", sessionId });
            }
            job.steer = steer;
          } }, signal, async () => {
          job.reason = "interactive-approval-required";
          return { behavior: "deny" };
        }, undefined, undefined, { ...(resume ? { threadId: resume, boundCwd: job.project } : { create: true, projectPath: job.project }),
          model: input.model, effort: input.effort });
        job.steer = undefined;
        if (!allowed(job) || signal.aborted) break;
        job.result = redactSecretsInText(result.text).slice(0, 4000);
        if (!result.ok || job.reason) {
          final = job.reason || !job.target.sessionId ? "unverified" : "failed";
          break;
        }
        if (!job.next) { final = "completed"; break; }
        resume = job.target.sessionId;
        if (!resume || !options.apps.conversations) break;
        const bound = await options.apps.conversations({ application, action: "bind", threadId: resume }, turn, signal);
        if (!bound.ok || bound.boundCwd !== job.project || !allowed(job) || signal.aborted) break;
        task = job.next;
        job.next = undefined;
        job.result = undefined;
      }
    } catch {
      final = "unverified";
    } finally {
      clearTimeout(timer);
      if (jobs.has(job.id)) {
        if (job.next) job.reason = "queued-instruction-not-sent";
        job.next = job.steer = undefined;
        job.state = final;
        if (allowed(job)) {
          if (job.target.sessionId) input.onReceipt?.(archivedBeforeSend
            ? { status: "unsent", reason: "archived", sessionId: job.target.sessionId }
            : { status: final === "unverified" ? "unknown" : final, sessionId: job.target.sessionId });
          options.deliver({ ...job.target, sessionId: job.target.sessionId ?? job.id }, final);
        } else discard(job);
      }
    }
  };
  function forThread(botId: string, threadId: string) {
    const mine = (job: Job) => job.target.botId === botId && job.target.threadId === threadId && !!allowed(job);
    return {
      hasJobs: () => [...jobs.values()].some(mine),
      active: (sources: readonly string[], codexSourceKey?: string) => [...jobs.values()]
        .filter(job => running(job) && sources.includes(job.target.application) && (codexSourceKey === undefined || job.codexSourceKey === codexSourceKey) && mine(job)).map(view),
      start(input: Start, valid: () => boolean) {
        const { application, projectPath, threadId: sessionId } = input;
        const job: Job = { id: randomUUID(), target: { botId, threadId, application, sessionId }, valid,
          project: projectPath ?? "", projectKey: projectPath ?? "", abort: new AbortController(), state: "running" };
        const turn = job.project && nativeApp(application) && allowed(job);
        if (!turn) return reply("Background execution requires a verified CLI project and control access.", false);
        if (application === "codex-desktop") job.codexSourceKey = options.apps.codexEvidence?.(application, turn).sourceKey;
        const invalid = () => reply("Choose an existing absolute project directory for the new native conversation.", false);
        try {
          job.projectKey = realpathSync.native(job.project);
          if (!sessionId) {
            if (!isAbsolute(job.project) || !statSync(job.project).isDirectory()) return invalid();
            job.project = realpathSync(job.project);
          }
        } catch {
          if (!sessionId) return invalid();
        }
        const active = [...jobs.values()].filter(running);
        if (active.length >= 8 || active.some(j => j.target.application === application && j.projectKey === job.projectKey)) return reply("Background slot busy. Not sent.", false);
        for (const prior of jobs.values()) {
          if (jobs.size < 32) break;
          if (!running(prior)) discard(prior);
        }
        jobs.set(job.id, job);
        void run(job, input).catch(() => { job.reason = "notification-failed"; });
        return reply({ ...view(job), status: "accepted", scope: "this host process", instruction: "Use jobs for results. Do not resubmit." });
      },
      async command(input: Command, signal: AbortSignal, approve: (value: object) => Promise<boolean>) {
        const { application, action, jobId, message } = input;
        const matches = (j: Job) => jobs.get(j.id) === j && mine(j) && (j.target.application === application || application === "all");
        if (action === "jobs") return reply({ jobs: [...jobs.values()].filter(j => matches(j) && (!jobId || j.id === jobId))
          .map(j => ({ ...view(j), result: jobId ? j.result : undefined })) });
        const job = jobId && jobs.get(jobId);
        const conflict = () => reply("Task changed or unavailable. Inspect jobs before taking another action.", false);
        if (!job || application !== job.target.application || !matches(job) || !available(job).actions.includes(action)) return conflict();
        if (action === "job_append" && (!message?.trim() || message.length > 4000)) return conflict();
        job.acting = true;
        const steer = job.steer;
        const sessionId = job.target.sessionId;
        const result = (status: string, ok = true) => reply({ application, jobId, sessionId, status, actions: ["jobs"] }, ok);
        try {
          if (message && await delegatedStorageRefusal(message, job.project)) return reply("Protected storage. Not sent.", false);
          const mode = action === "job_stop" ? "interrupt" : steer ? "steer" : "queue-after-success";
          if (signal.aborted || !await approve({ ...receipt(job), action, mode, message }) || signal.aborted || !matches(job)
            || job.state !== "running" || job.abort.signal.aborted || job.steer !== steer || job.target.sessionId !== sessionId
            || action === "job_append" && job.reason) return conflict();
          if (mode === "interrupt") {
            job.state = "stopping";
            job.abort.abort();
            return result("stop-requested");
          }
          if (!steer) { job.next = message; return result("queued"); }
          let outcome: SteerOutcome;
          try { outcome = await steer(message!); } catch { outcome = "indeterminate"; }
          const current = matches(job);
          if (outcome === "indeterminate" || !current) {
            job.reason = uncertainAppend.reason;
            if (!running(job)) job.state = "unverified";
            return reply({ status: "indeterminate", jobId, ...uncertainAppend,
              ...(current ? { application, sessionId, actions: ["jobs"] } : {}) }, false);
          }
          return result(outcome, outcome === "steered");
        } finally { job.acting = false; }
      },
    };
  }
  return { forThread, invalidate(application: string) { for (const job of jobs.values()) if (job.target.application === application) discard(job); },
    dispose() { for (const job of jobs.values()) discard(job); } };
}
export type CodingJobs = ReturnType<ReturnType<typeof createCodingJobs>["forThread"]>;
