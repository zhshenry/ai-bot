import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { Socket } from "node:net";
import { DatabaseSync } from "node:sqlite";
import { runInNewContext } from "node:vm";
import { randomUUID } from "node:crypto";
import { workBuddyProjectKey } from "../desktop-apps/workbuddy-history.ts";

const profile = process.env.FAKE_WORKBUDDY_CONTROL_PROFILE!;
if (!profile) throw new Error("A private WorkBuddy fixture profile is required.");
const pageUrl = pathToFileURL(join(profile, "index.html")).href;
const callbacks = new Set<(channel: string, value: unknown) => void>();
const running = new Map<string, { resolve(value: unknown): void; reject(error: Error): void; message: string; requestId?: string }>();
const write = (channel: string, args: unknown[]) => appendFileSync(join(profile, "control-writes.jsonl"), JSON.stringify({ channel, args }) + "\n");
const db = <T>(fn: (db: DatabaseSync) => T) => { const connection = new DatabaseSync(join(profile, "workbuddy.db")); try { return fn(connection); } finally { connection.close(); } };
const record = (id: string) => db(db => db.prepare("SELECT * FROM sessions WHERE id=? AND deleted_at IS NULL").get(id)) as Record<string, any> | undefined;
const account = () => JSON.parse(readFileSync(join(profile, "auth.info"), "utf8")).account.uid as string;
const foregroundFile = join(profile, "foreground.json");
const foreground = () => existsSync(foregroundFile) ? JSON.parse(readFileSync(foregroundFile, "utf8")) as { id?: string; activity?: number; turnId?: string } : {};
const emit = (id: string, value: Record<string, unknown>) => { for (const callback of callbacks) callback("session:event", { sessionId: id, ...value }); };
function complete(id: string, reason = "end_turn") {
  const row = record(id), active = running.get(id); if (!row || !active) return;
  const directory = join(profile, "projects", workBuddyProjectKey(row.cwd)); mkdirSync(directory, { recursive: true });
  const file = join(directory, id + ".jsonl");
  const lines = existsSync(file) ? readFileSync(file, "utf8").split("\n").filter(line => { try { JSON.parse(line); return true; } catch { return false; } }) : [];
  const answer = "Owned WorkBuddy answer for " + active.message;
  writeFileSync(file, [...lines, JSON.stringify({ type: "message", role: "user", content: active.message }), JSON.stringify({ type: "message", role: "assistant", content: answer })].join("\n") + "\n");
  emit(id, { update: { sessionUpdate: "agent_message_chunk", content: { type: "text", text: answer } } });
  running.delete(id); db(db => db.prepare("UPDATE sessions SET status='completed',updated_at=? WHERE id=?").run(Date.now(), id)); active.resolve({ stopReason: reason });
}
const native = async (channel: string, _options: unknown, ...args: any[]) => {
  if (channel === "auth:getAccount") return { uid: account(), token: "PRIVATE_VENDOR_TOKEN" };
  const [id] = args;
  if (channel === "session:get") {
    const row = record(id); if (!row) return null;
    const external = foreground(), busy = running.has(id) || external.id === id;
    return { sessionId: row.id, userId: row.user_id, cwd: row.cwd, status: busy ? "working" : "completed", isProcessing: busy, lastBackendActivityAt: external.id === id ? external.activity : row.updated_at,
      eventHistory: external.id === id ? [{ update: { sessionUpdate: "user_message_chunk" }, _meta: { "codebuddy.ai": { messageId: external.turnId ?? "foreground-turn" } } }] : [],
      config: { model: row.model }, name: row.custom_title || row.title, secret: "PRIVATE_VENDOR_TOKEN" };
  }
  if (channel === "session:load") return { loaded: true, sessionId: id };
  write(channel, args);
  if (channel === "session:create") {
    const created = "created-" + randomUUID();
    db(db => db.prepare("INSERT INTO sessions VALUES (?,?,?,?,?,?,?,?,?,?,?,?)").run(created, args[0].cwd, account(), "Created WorkBuddy chat", null, "native-model-A", "Idle", Date.now(), null, 0, 0, "local"));
    return { sessionId: created, cwd: args[0].cwd, userId: account(), status: "pending", config: { model: "native-model-A" }, isProcessing: false };
  }
  if (!record(id) || record(id)?.user_id !== account()) throw new Error("Unowned fixture session.");
  if (channel === "session:rename") return db(db => db.prepare("UPDATE sessions SET custom_title=? WHERE id=?").run(args[1], id));
  if (channel === "session:delete") { db(db => db.prepare("UPDATE sessions SET deleted_at=1 WHERE id=?").run(id)); return { status: "deleted" }; }
  if (channel === "session:cancel") { const active = running.get(id); running.delete(id); active?.resolve({ stopReason: "cancelled" }); if (foreground().id === id) writeFileSync(foregroundFile, "{}"); return; }
  if (channel === "session:sendMessage") {
    const message = args[1][0].text;
    return new Promise((resolve, reject) => {
      running.set(id, { resolve, reject, message });
      if (message.includes("fixture-permission")) {
        running.get(id)!.requestId = "native-permission";
        emit(id, { type: "permissionRequest", requestId: "native-permission", request: { options: [{ kind: "allow_once", optionId: "once" }, { kind: "allow_always", optionId: "always" }], toolCall: { toolCallId: "tool-1", rawInput: { name: "FixtureWrite", command: "fixture only" } } } });
      } else if (!message.includes("fixture-wait")) complete(id);
    });
  }
  if (channel === "session:resolvePermission") { if (args[2] !== "once" || running.get(id)?.requestId !== args[1]) throw new Error("Wrong permission target."); complete(id); return true; }
  if (channel === "session:rejectPermission") { const active = running.get(id); running.delete(id); active?.reject(new Error("Permission denied")); return true; }
  throw new Error("Unsupported fixture channel " + channel);
};
const context = { workbuddyDesktop: { appVersion: "5.13.1" }, __wbInvoke: native, __wbEventBridge: (callback: (channel: string, value: unknown) => void) => { callbacks.add(callback); return () => callbacks.delete(callback); } };
const input = new Socket({ fd: 3, readable: true, writable: false });
const output = new Socket({ fd: 4, readable: false, writable: true });
let buffered = "";
input.on("data", chunk => {
  buffered += chunk.toString();
  for (let index = buffered.indexOf("\0"); index >= 0; index = buffered.indexOf("\0")) {
    const message = JSON.parse(buffered.slice(0, index)); buffered = buffered.slice(index + 1);
    void (async () => {
      let result: unknown;
      if (message.method === "Target.getTargets") result = { targetInfos: [{ targetId: "workbuddy-main", type: "page", url: pageUrl }] };
      else if (message.method === "Target.getTargetInfo") result = { targetInfo: { targetId: "workbuddy-main", type: "page", url: pageUrl } };
      else if (message.method === "Target.attachToTarget") {
        output.write(JSON.stringify({ method: "Target.attachedToTarget", params: { sessionId: "private-page", targetInfo: { targetId: "workbuddy-main", type: "page", url: pageUrl } } }) + "\0");
        result = { sessionId: "private-page" };
      }
      else if (message.method === "Target.detachFromTarget") result = {};
      else if (message.method === "Runtime.evaluate") {
        try { result = { result: { value: await runInNewContext(message.params.expression, context) } }; }
        catch { result = { result: {}, exceptionDetails: { text: "Native fixture rejected the operation" } }; }
      } else throw new Error("Unexpected private-pipe method " + message.method);
      output.write(JSON.stringify({ id: message.id, ...(message.sessionId ? { sessionId: message.sessionId } : {}), result }) + "\0");
    })().catch(() => process.exit(1));
  }
});
input.on("end", () => process.exit(0));
