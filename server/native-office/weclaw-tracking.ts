import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import type { DesktopChatIdentity } from "./weclaw-chats.ts";
import type { WeclawAgentLink } from "./weclaw-desktop.ts";

export const modelName = z.string().max(1024).regex(/^[^\s:\p{C}]+:[^\s\p{C}]+$/u);
export const traceName = z.string().regex(/^[A-Za-z0-9._:-]{1,128}$/).refine(id => id !== "." && id !== "..");
export function modelFields(model: string) {
  const split = modelName.parse(model).indexOf(":");
  return { providerID: model.slice(0, split), modelID: model.slice(split + 1) };
}

const envelope = z.object({
  agent_id: z.string().min(1).max(128), trace_id: traceName, payload: z.object({
    type: z.string(), properties: z.record(z.string(), z.unknown()).optional()
  })
});
const infoSchema = z.object({
  sessionID: z.string().regex(/^ses_[a-zA-Z0-9]{1,160}$/),
  role: z.literal("assistant"), id: z.string().regex(/^msg_[a-zA-Z0-9]{1,160}$/),
  parentID: z.string().regex(/^msg_[a-zA-Z0-9]{1,160}$/).optional(),
  providerID: z.string().optional(), modelID: z.string().optional()
});
const stages = new Map([
  ["bridge.chat.started", "running"], ["hwqueue.wait", "waiting-model"],
  ["permission.asked", "waiting-user"], ["question.asked", "waiting-user"],
  ["bridge.chat.error", "failed"], ["bridge.chat.paused", "paused"], ["bridge.assistant_round_done", "completed"],
]);
const terminal = new Set(["completed", "failed", "cancelled", "mismatch"]);
interface Observation {
  agentId: string; traceId: string; status: string; updated: number;
  sessionId?: string; requestedSessionId?: string; messageId?: string; replyId?: string;
  actualModel?: string; requestedModel?: string; observedModel?: string; stream?: string;
  correlationLost?: boolean;
}

export class WeclawLedger {
  private readonly db: DatabaseSync;
  constructor(root: string, identity: DesktopChatIdentity) {
    const key = createHash("sha256").update(JSON.stringify([identity.account.toLowerCase(), identity.env, identity.uuid])).digest("hex");
    const dir = join(root, "native-office", "weclaw");
    mkdirSync(dir, { recursive: true });
    this.db = new DatabaseSync(join(dir, key + ".sqlite"));
    this.db.exec(`PRAGMA busy_timeout=1500;
      CREATE TABLE IF NOT EXISTS tasks(agent TEXT, trace TEXT, payload TEXT NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY(agent,trace));
      CREATE TABLE IF NOT EXISTS models(target TEXT PRIMARY KEY, model TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS listener(id INTEGER PRIMARY KEY, stream TEXT, seen INTEGER)`);
  }
  close() { this.db.close(); }
  preference(link: WeclawAgentLink, update?: string | null) {
    const key = JSON.stringify([link.agentId, link.groupId, link.sessionId, link.directory]);
    if (update === null) this.db.prepare("DELETE FROM models WHERE target=?").run(key);
    else if (update) this.db.prepare("INSERT OR REPLACE INTO models VALUES (?,?)").run(key, modelName.parse(update));
    const value = this.db.prepare("SELECT model FROM models WHERE target=?").get(key)?.model;
    return value ? modelName.parse(value) : undefined;
  }
  heartbeat(stream: string) {
    this.db.prepare("INSERT OR REPLACE INTO listener VALUES(1,?,?)").run(stream, Date.now());
  }
  disconnect(stream: string) { this.db.prepare("DELETE FROM listener WHERE stream=?").run(stream); }
  stream() {
    const row = this.db.prepare("SELECT stream FROM listener WHERE seen>?").get(Date.now() - 45000);
    return typeof row?.stream === "string" ? row.stream : undefined;
  }
  private get(agent: string, trace: string) {
    const raw = this.db.prepare("SELECT payload FROM tasks WHERE agent=? AND trace=?").get(agent, trace);
    return raw ? JSON.parse(String(raw.payload)) as Observation : undefined;
  }
  private put(task: Observation) {
    task.updated = Date.now();
    this.db.prepare("INSERT OR REPLACE INTO tasks VALUES (?,?,?,?)").run(task.agentId, task.traceId, JSON.stringify(task), task.updated);
  }
  cancelled(agentId: string, traceId: string) {
    const task = this.get(agentId, traceId);
    if (task && !terminal.has(task.status)) this.put({ ...task, status: "cancelled" });
  }
  submit(link: WeclawAgentLink, traceId: string, requestedModel?: string) {
    this.put({ agentId: link.agentId, traceId, requestedSessionId: link.sessionId, requestedModel, status: "unknown", updated: 0 });
  }
  task(agent: string, trace: string) {
    const row = this.get(agent, trace);
    if (!row) return;
    const live = row.stream && row.stream === this.stream();
    delete row.stream;
    if (row.status === "mismatch" || (row.correlationLost && row.status !== "failed") || (!terminal.has(row.status) && !live)) row.status = "unknown";
    return row;
  }
  recent(link: WeclawAgentLink) {
    return this.db.prepare("SELECT trace FROM tasks WHERE agent=? ORDER BY updated DESC LIMIT 32").all(link.agentId)
      .map(row => this.task(link.agentId, String(row.trace))).filter(t => t && !t.correlationLost && (t.sessionId ?? t.requestedSessionId) === link.sessionId).slice(0, 5);
  }
  observe(raw: unknown, links: WeclawAgentLink[], stream: string) {
    const parsed = envelope.safeParse(raw);
    if (!parsed.success) return;
    const { agent_id: agentId, trace_id: traceId, payload } = parsed.data;
    const allowed = links.filter(link => link.agentId === agentId);
    if (!allowed.length) return;
    const props = payload.properties ?? {};
    const prior = this.get(agentId, traceId);
    if (prior && terminal.has(prior.status)) return;
    const row: Observation = prior ?? { agentId, traceId, status: "unknown", updated: 0 };
    if (row.stream && row.stream !== stream) return;
    if (!prior && payload.type !== "bridge.chat.started") return;
    row.stream = stream;
    const info = payload.type === "message.updated" ? infoSchema.safeParse(props.info).data : undefined;
    const session = info?.sessionID ?? props.sessionID ?? props.session_id;
    if (session !== undefined) {
      if (row.requestedSessionId && row.requestedSessionId !== session || row.sessionId && row.sessionId !== session) {
        this.put({ agentId, traceId, status: "mismatch", correlationLost: true, updated: 0 }); return;
      }
      if (!allowed.some(link => link.sessionId === session)) return;
      row.sessionId = String(session);
    }
    if (payload.type === "bridge.chat.started") {
      const { observationModelProviderID: p, observationModelID: m } = props;
      if (typeof p === "string" && typeof m === "string") row.observedModel = modelName.safeParse(p + ":" + m).data;
      this.db.prepare("DELETE FROM tasks WHERE rowid IN (SELECT rowid FROM tasks ORDER BY updated DESC LIMIT -1 OFFSET 2000)").run();
    } else if (info) {
      if (row.messageId && info.parentID && row.messageId !== info.parentID) { row.correlationLost = true; this.put(row); return; }
      row.messageId ??= info.parentID;
      row.replyId = info.id;
      if (info.providerID && info.modelID) row.actualModel = modelName.safeParse(info.providerID + ":" + info.modelID).data;
      row.status = "running";
    } else if (payload.type === "message.part.updated") {
      const tool = z.object({ type: z.literal("tool"), state: z.object({ status: z.enum(["pending", "running"]) }) }).safeParse(props.part);
      if (!tool.success) return;
      row.status = "tool";
    } else if (payload.type === "session.error") {
      if (props.blocking === true) row.status = "failed";
      else { row.status = "unknown"; row.correlationLost = true; }
    } else if (!stages.has(payload.type)) return;
    const next = stages.get(payload.type);
    if (next && terminal.has(next) && !row.sessionId && !row.requestedSessionId) return;
    if (next === "completed" && !row.sessionId) return;
    if (next === "failed") delete row.correlationLost;
    if (next) row.status = next;
    this.put(row);
  }
}
