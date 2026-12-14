import { createHash, randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import { hermesPath, withHermesGateway, type HermesSource } from "./hermes-gateway.ts";
import type { CliControlApproval } from "./native-cli-control.ts";

export const hermesControlActions = ["active_list", "status", "rename", "delete", "steer", "interrupt"] as const;
export interface HermesCliControl {
  application: "hermes"; action: typeof hermesControlActions[number]; threadId?: string;
  sessionKey?: string; runtimeKey?: string; title?: string; message?: string;
}
const hash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
const text = (value: unknown): value is string => typeof value === "string" && value.length > 0 && value.length <= 500;
const integer = (value: unknown) => Number.isSafeInteger(value) && Number(value) >= 0;

export async function controlHermesCli(source: HermesSource, query: HermesCliControl, approve: CliControlApproval): Promise<Record<string, unknown>> {
  return withHermesGateway(source, async rpc => {
    if (query.action === "active_list") {
      const result = await rpc.request("session.active_list", {});
      if (!Array.isArray(result?.sessions)) throw new Error("Hermes did not return a verifiable active session list.");
      source.assertCurrent();
      return { sessions: result.sessions.filter((row: any) => text(row.id)).slice(0, 20).map((row: any) => ({
        threadId: row.id, title: String(row.title ?? row.id).slice(0, 200), model: text(row.model) ? row.model : undefined,
        status: ["working", "waiting", "starting", "idle"].includes(row.status) ? row.status : "unknown",
      })), truncated: result.sessions.length > 20 };
    }
    const snapshot = async () => {
      const row = await rpc.request("session.resume", { session_id: query.threadId, omit_messages: true });
      if (row?.session_id !== query.threadId || row.authority_epoch !== rpc.epoch || typeof row.running !== "boolean"
        || !integer(row.revision) || !integer(row.execution_generation) || !text(row.info?.cwd) || !isAbsolute(row.info.cwd)
        || typeof row.info.profile_id !== "string" || hermesPath(row.info.profile_id) !== hermesPath(source.home)
        || !Array.isArray(row.pending) || !Array.isArray(row.open_requests)) throw new Error("Hermes did not verify the selected session, project and runtime generation.");
      const title = String(row.info.title ?? query.threadId).slice(0, 200);
      const model = text(row.info.model) ? row.info.model : undefined;
      const sessionKey = hash([hermesPath(source.home), source.cli, query.threadId, hermesPath(row.info.cwd), model]);
      return { row, threadId: query.threadId, title, project: row.info.cwd as string, model,
        status: row.running ? "running" : row.open_requests.length ? "waiting" : "idle", sessionKey,
        runtimeKey: hash([sessionKey, rpc.instance, rpc.epoch, row.revision, row.execution_generation, row.running, row.pending, row.open_requests]) };
    };
    let current = await snapshot();
    source.assertCurrent();
    const summary = ({ row, ...item }: typeof current) => ({ ...item, revision: row.revision, executionGeneration: row.execution_generation });
    if (query.action === "status") return summary(current);
    if (query.sessionKey !== current.sessionKey) throw new Error("The chosen Hermes source or session changed. Check status again.");
    const runtimeAction = query.action === "steer" || query.action === "interrupt";
    if (runtimeAction && (query.runtimeKey !== current.runtimeKey || !current.row.running)) throw new Error("The chosen Hermes execution changed or ended. Check status again.");
    if (query.action === "delete" && (current.row.running || current.row.pending.length || current.row.open_requests.length)) throw new Error("A running, queued or waiting Hermes session cannot be deleted.");
    if (!await approve({ application: "Hermes CLI", action: query.action, threadId: query.threadId, title: current.title, project: current.project,
      ...(query.title ? { newTitle: query.title } : {}), ...(query.message ? { message: query.message } : {}),
      ...(query.action === "delete" ? { scope: "Native deletion includes the selected conversation's compression lineage." } : {}) })) throw new Error("Permission denied or expired. Leave the session as it is.");
    source.assertCurrent();
    const confirmed = await snapshot();
    if (confirmed.runtimeKey !== current.runtimeKey) throw new Error("The Hermes session changed during confirmation. Check status before acting.");
    current = confirmed;
    const requestId = randomUUID();
    const unverified = () => ({ threadId: query.threadId, status: "unverified", requestId,
      hint: "Read the current status and original history before considering another request. This write was not retried." });
    try {
      source.assertCurrent();
      if (runtimeAction) {
        const result = await rpc.request(query.action === "steer" ? "session.steer" : "session.interrupt", {
          session_id: query.threadId, execution_generation: current.row.execution_generation,
          ...(query.action === "steer" ? { text: query.message } : { hold_queue: true }),
        });
        source.assertCurrent();
        if (query.action === "steer") return result?.status === "queued" && result.execution_generation === current.row.execution_generation
          && result.authority_epoch === rpc.epoch ? { threadId: query.threadId, status: "instructionQueued", executionGeneration: current.row.execution_generation } : unverified();
        if (result?.ref?.session_id !== query.threadId || typeof result.ref.profile_id !== "string" || hermesPath(result.ref.profile_id) !== hermesPath(source.home)
          || result.instance_id !== rpc.instance || result.authority_epoch !== rpc.epoch
          || result.execution_generation !== current.row.execution_generation) return unverified();
        const after = await snapshot();
        source.assertCurrent();
        return { threadId: query.threadId, status: !after.row.running && after.row.execution_generation === current.row.execution_generation ? "interrupted" : "interruptRequested" };
      }
      const result = await rpc.request("session.mutate", { session_id: query.threadId, operation: query.action,
        payload: query.action === "rename" ? { title: query.title!.trim() } : {}, request_id: requestId,
        expected_revision: current.row.revision, ...(query.action === "delete" ? { expected_generation: current.row.execution_generation } : {}) });
      source.assertCurrent();
      if (result?.session_id !== query.threadId || result.operation !== query.action || result.revision !== current.row.revision + 1) return unverified();
      if (query.action === "delete") return Array.isArray(result.deleted_ids) && result.deleted_ids.every(text) && result.deleted_ids.includes(query.threadId)
        ? { threadId: query.threadId, status: "deleted", requestId, deletedIds: result.deleted_ids.slice(0, 100) } : unverified();
      const after = await snapshot();
      source.assertCurrent();
      return after.title === query.title!.trim() ? { threadId: query.threadId, status: "renamed", title: after.title, requestId } : unverified();
    } catch (error) { if ((error as { code?: number }).code === -32601) throw error; return unverified(); }
  });
}
