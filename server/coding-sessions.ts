import { randomUUID } from "node:crypto";
import { z } from "zod";
import { applicationRequest, applicationResult, type ApplicationReceipt } from "../shared/application-task.ts";
import { allowsTool } from "../shared/tool-scope.ts";
import type { CodingSessionAction, CodingSessionView } from "../shared/coding-sessions.ts";
import type { NativeCliApps } from "./native-cli-apps.ts";
import type { InstanceConfigMap, SendTurnInput } from "./contracts.ts";
import { parseCliControl, permitsCliSessionAction, permitsCliSessionRead } from "./native-cli-control.ts";
import { delegatedStorageRefusal } from "./internal-storage-guard.ts";
import { ownerOrAdmin, fromPairedDevice } from "./request-auth.ts";
import { PASS, type RouteHandler } from "./routes/table.ts";
import { onLocalConnectionChange } from "./desktop-apps/connector.ts";
import { createCodingJobs } from "./coding-jobs.ts";
import { createCodingWatches, type WatchTarget } from "./coding-watches.ts";
import { observeCoding, type CodingReading } from "./coding-observation.ts";

const request = z.strictObject({
  botId: z.string().min(1), threadId: z.string().min(1), messageId: z.string().min(1),
  action: z.enum(["inspect", "track", "untrack", "stop", "steer", "queue"]),
  token: z.uuid().optional(), message: z.string().trim().min(1).max(4000).optional(),
});
type Input = z.infer<typeof request>;
type Options = {
  apps: NativeCliApps;
  file: string;
  configs(): InstanceConfigMap;
  parent(botId: string, threadId: string): SendTurnInput | undefined;
  messages(threadId: string): readonly (Parameters<typeof applicationRequest>[0] & { id: string; turnId?: string })[];
  recordReceipt?(threadId: string, messageId: string, receipt: ApplicationReceipt): void;
  recordQueue(target: WatchTarget & { sessionId: string }, receipt: string, queued: boolean): void;
  deliver: Parameters<typeof createCodingWatches>[0]["deliver"];
};
type Ticket = { valid(): boolean; expires: number; identity: string; selection: string; actions: CodingSessionAction[] };

function nativeAction(application: string, action: CodingSessionAction) {
  return action === "stop" && application !== "claude" ? "interrupt" : action;
}

export function createCodingSessions(options: Options) {
  const { apps } = options;
  const tickets = new Map<string, Ticket>();
  const permission = (target: WatchTarget) => {
    const turn = options.parent(target.botId, target.threadId);
    return turn && !turn.guestConfined && permitsCliSessionRead(turn.toolScope, target.application) &&
      apps.list().some(app => app.id === target.application) ? turn : undefined;
  };
  const read = async (target: WatchTarget, signal: AbortSignal) => {
    const parent = permission(target);
    if (!parent) return null;
    const result = await observeCoding(apps, options.configs(), parent, target, signal);
    return permission(target) ? result : null;
  };
  const watches = createCodingWatches({ file: options.file, async read(target, signal) {
    const result = await read(target, signal);
    if (result || !target.sessionId || !permission(target)) return result;
    return { identity: "", state: "unknown" };
  }, deliver(target, event, count) {
    if (permission(target)) options.deliver(target, event, count);
  } });
  const jobs = createCodingJobs(options);
  const unsubscribe = onLocalConnectionChange(id => { watches.invalidate(id); jobs.invalidate(id); });

  function bindCodexReceipt(target: WatchTarget, turnId: string, messageId: string) {
    const { application, threadId } = target;
    const parent = permission(target);
    if (!parent || !options.recordReceipt || (application !== "codex" && application !== "codex-desktop")) return;
    const source = apps.codexEvidence?.(application, parent).sourceKey;
    const valid = apps.captureSource?.(application);
    return (receipt: ApplicationReceipt) => {
      const current = valid?.() && permission(target);
      if (!current || !allowsTool(current.toolScope, { kind: "native", name: "run_cli" }) ||
          apps.codexEvidence?.(application, current).sourceKey !== source) return;
      const row = options.messages(threadId).find(message => message.id === messageId && message.turnId === turnId);
      const call = row && applicationRequest(row);
      if (!row?.tool || row.tool.ok === false || call?.app !== application || !receipt.sessionId ||
          (!call.creating && call.target !== receipt.sessionId) ||
          (row.tool.applicationReceipt?.sessionId && row.tool.applicationReceipt.sessionId !== receipt.sessionId)) return;
      options.recordReceipt?.(threadId, messageId, receipt);
    };
  }

  const watch = async (target: WatchTarget, start: boolean, signal: AbortSignal, approve: (preview: object) => Promise<boolean>) => {
    if (!permission(target)) return false;
    if (!start) return watches.cancel(target);
    const valid = apps.captureSource?.(target.application);
    if (!valid?.()) return false;
    const reading = await read(target, AbortSignal.any([signal, AbortSignal.timeout(8000)]));
    if (!reading || !valid() || (target.sessionId && !["running", "waiting"].includes(reading.state))) return false;
    if (!await approve({ application: target.application, session: target.sessionId, project: reading.project,
      turn: reading.turnId, watch: target.sessionId ? "this execution" : "newly discovered sessions", maximumHours: 24 })) return false;
    return !signal.aborted && valid() && !!permission(target) && watches.start(target, reading.identity);
  };

  const resolve = (input: Input) => {
    const { botId, threadId, messageId } = input;
    const row = options.messages(threadId).find(message => message.id === messageId);
    const call = row && applicationRequest(row);
    if (!row?.tool || !call || call.name !== "RUN_CLI") return;
    const receipt = applicationResult(call, row.tool);
    const sessionId = receipt.sessionId ?? (row.tool.ok === undefined ? call.target : undefined);
    if (!sessionId || receipt.status === "unsent") return;
    return { botId, threadId, sessionId, application: call.app, project: call.project };
  };

  function actions(target: WatchTarget, reading: CodingReading, parent: SendTurnInput) {
    const result: CodingSessionAction[] = [];
    const active = reading.state === "running" || reading.state === "waiting";
    if (watches.has(target)) result.push("untrack");
    else if (active) result.push("track");
    if (active && reading.controllable) {
      for (const action of ["stop", "steer", "queue"] as const) {
        if (reading.state === "waiting" && action !== "stop") continue;
        const op = nativeAction(target.application, action);
        if (permitsCliSessionAction(parent.toolScope, target.application, op) &&
            parseCliControl({ application: target.application, threadId: target.sessionId, ...reading.keys, action: op, message: "preview" })) result.push(action);
      }
    }
    return result;
  }

  async function handle(input: Input): Promise<CodingSessionView | undefined> {
    const { action, token, message } = input;
    if (!options.parent(input.botId, input.threadId)) return;
    const target = resolve(input);
    if (!target || !permission(target)) return;
    const selection = JSON.stringify([target, input.messageId]);
    const valid = apps.captureSource?.(target.application);
    if (!valid?.()) return;
    const ticket = token && tickets.get(token);
    if (action !== "inspect") {
      if (!ticket || !ticket.valid() || ticket.expires <= Date.now() || ticket.selection !== selection || !ticket.actions.includes(action)) return;
      tickets.delete(token!);
      if ((action === "steer" || action === "queue") !== !!message) return;
    }
    const base = (state: CodingSessionView["state"]): CodingSessionView => ({ state, actions: [], tracking: watches.has(target), observedAt: Date.now() });
    if (action === "untrack") return watches.cancel(target) ? base("unknown") : undefined;
    const reading = await read(target, AbortSignal.timeout(8000)).catch(() => null);
    const parent = permission(target);
    const current = () => valid() && !!permission(target) && JSON.stringify([resolve(input), input.messageId]) === selection;
    if (!parent || !current()) return;
    if (!reading || target.project && target.project !== reading.project) return action === "inspect" ? base("unknown") : undefined;
    const allowed = actions(target, reading, parent);
    const view = { ...base(reading.state), actions: allowed, project: reading.project, turnId: reading.turnId };
    if (action === "inspect") {
      if (!allowed.length) return view;
      for (const [id, t] of tickets) if (t.expires <= Date.now() || tickets.size >= 256) tickets.delete(id);
      const key = randomUUID();
      tickets.set(key, { expires: Date.now() + 60_000, valid, selection, identity: reading.identity, actions: allowed });
      return { ...view, token: key };
    }
    if (!ticket || ticket.identity !== reading.identity || !ticket.valid() || ticket.expires <= Date.now() || !allowed.includes(action)) return;
    if (action === "track") {
      if (!await watches.start(target, reading.identity)) return;
      return { ...view, tracking: true, actions: [] };
    }
    const op = nativeAction(target.application, action);
    const query = parseCliControl({ application: target.application, threadId: target.sessionId, ...reading.keys, action: op, message });
    if (!query || !apps.control || message && await delegatedStorageRefusal(message, reading.project)) return;
    const confirmed = () => {
      const now = permission(target);
      return !!now && ticket.valid() && ticket.expires > Date.now() && current() && permitsCliSessionAction(now.toolScope, target.application, op);
    };
    if (!confirmed()) return;
    try {
      const result = await apps.control(query, parent, AbortSignal.timeout(15_000), async () => confirmed(), false, reading.codexTarget);
      const receipt = current() && ticket.valid() && JSON.parse(result.text);
      const status = result.ok && receipt?.status;
      if (action === "queue" && target.application === "codex" && z.uuid().safeParse(receipt?.receiptId).success) {
        options.recordQueue(target, receipt.receiptId, status === "queued");
      }
      if (status === "stopped" || status === "interrupted") return { ...base("stopped"), outcome: "stopped" };
      if (status === "queued" && receipt.receiptId) return { ...base(reading.state), outcome: "queued" };
      if (["instructionAccepted", "interruptRequested", "accepted"].includes(status)) return { ...base(reading.state), outcome: "accepted" };
    } catch { /* A lost response may follow a successful native write. */ }
    return { ...base("unknown"), outcome: "unverified" };
  }

  function forTurn(botId: string, threadId: string, messageForItem: (itemId: string) => string | undefined):
    Pick<SendTurnInput, "codingJobs" | "codingWatch" | "bindCodexReceipt"> {
    return {
      codingJobs: jobs.forThread(botId, threadId),
      codingWatch: (application, sessionId, start, signal, approve) => watch({ botId, threadId, application, sessionId }, start, signal, approve),
      bindCodexReceipt(turnId, itemId, application) {
        const messageId = messageForItem(itemId);
        if (messageId) return bindCodexReceipt({ botId, threadId, application }, turnId, messageId);
      },
    };
  }

  const routes: RouteHandler = async ({ path, method, req, res, auth, json, readBody }) => {
    if (path !== "/api/coding-sessions" || method !== "POST") return PASS;
    if (!ownerOrAdmin(auth) || fromPairedDevice(req, auth)) return json(res, 403, { error: "Local owner access required." });
    const parsed = request.safeParse(await readBody(req, 32768));
    if (!parsed.success) return json(res, 400, { error: "Invalid session request." });
    const view = await handle(parsed.data).catch(() => undefined);
    if (!view) return json(res, 409, { error: "The selected session could not be verified. Refresh its status." });
    return json(res, 200, view);
  };
  return { routes, watch, handle, forTurn, jobs: jobs.forThread, dispose() { jobs.dispose(); unsubscribe(); watches.dispose(); tickets.clear(); } };
}
