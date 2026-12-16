import { existsSync, realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { sameBoundAccount } from "./meeting-content.ts";
import { WeclawFailure, type WeclawReason } from "./weclaw-gateway.ts";

export interface DesktopChat { agentId: string; title: string | null; projectId: string | null; updated?: string; sharedId?: boolean }
export type ChatRegistry = { state: "verified"; chats: DesktopChat[] } | { state: "unverified" | "unavailable"; reason: WeclawReason };
export interface DesktopChatIdentity { account: string; env: string; uuid: string }

export function desktopChatMetadata(agentId: string | undefined, registry: ChatRegistry) {
  const chat = registry.state === "verified" ? registry.chats.find(row => row.agentId === agentId) : undefined;
  return { ...(chat?.title !== undefined && chat.title !== null ? { title: chat.title } : {}), titleSource: chat?.title !== undefined && chat.title !== null ? "desktop" : "engine", desktopVisibility: chat ? "registered" : agentId && registry.state === "verified" ? "pending" : "unverified" };
}

export function hasSharedHome() {
  return existsSync(join(process.env.APPDATA || join(process.env.USERPROFILE || homedir(), "AppData", "Roaming"), "weclaw-desktop", "sqlite", "pro", "home.sqlite"));
}

function homeFile() {
  const user = realpathSync(process.env.USERPROFILE || homedir());
  const roaming = realpathSync(process.env.APPDATA || join(user, "AppData", "Roaming"));
  const file = realpathSync(join(roaming, "weclaw-desktop", "sqlite", "pro", "home.sqlite"));
  for (const [base, target] of [[user, roaming], [roaming, file]] as const) {
    const path = relative(base, target);
    if (path === ".." || path.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) || isAbsolute(path) || target.startsWith("\\\\")) throw new WeclawFailure("Invalid Desktop profile path.", { reason: "offline-source-unverified" });
  }
  return file;
}

export function readWeclawChatRegistry(env: string | undefined, account: string, identity?: DesktopChatIdentity): ChatRegistry {
  if (!identity) return { state: "unverified", reason: "chat-identity-unverified" };
  if (!sameBoundAccount(account, identity.account) || env !== identity.env) throw new WeclawFailure("Desktop Chat identity changed.", { reason: "account-mismatch", preflight: true });
  if (env !== "pro" || !identity.uuid || identity.uuid.length > 128 || /\s/u.test(identity.uuid) || [...identity.uuid].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return { state: "unverified", reason: "chat-identity-unverified" };
  let database: DatabaseSync | undefined;
  try {
    const file = homeFile();
    database = new DatabaseSync(file, { readOnly: true }); database.exec("PRAGMA busy_timeout = 1000; BEGIN");
    const version = database.prepare("PRAGMA user_version").get();
    const columns = database.prepare("PRAGMA table_info(Chat)").all();
    if (version?.user_version !== 0 || !["Id", "Uuid", "Title", "CreateTime", "EndTime", "Answer", "IsTop", "Type", "TypeId", "ProjectId", "CreatedFrom", "ChatMode"].every(name => columns.some(row => row.name === name)) || columns.find(row => row.name === "Id")?.pk !== 1 || columns.find(row => row.name === "Uuid")?.pk !== 2) return { state: "unavailable", reason: "unsupported-schema" };
    const rows = database.prepare('SELECT Id, Title, TypeId, ProjectId, COALESCE(NULLIF(EndTime,\'\'), CreateTime) AS updated, EXISTS(SELECT 1 FROM Chat b WHERE b.Id=c.Id AND b.Uuid<>c.Uuid) AS sharedId FROM Chat c WHERE Uuid = ? AND Id = TypeId ORDER BY updated DESC, Id LIMIT 100001').all(identity.uuid);
    if (rows.length > 100000) return { state: "unavailable", reason: "unsupported-schema" };
    const chat = z.object({ agentId: z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/), title: z.string().max(1000).nullable(), projectId: z.string().max(128).nullable(), updated: z.string().max(64).optional(), sharedId: z.boolean().optional() });
    const chats = z.array(chat).parse(rows.map(row => ({ agentId: row.Id, title: row.Title, projectId: row.ProjectId, ...(row.updated ? { updated: row.updated } : {}), ...(row.sharedId ? { sharedId: true } : {}) })));
    return { state: "verified", chats };
  } catch (error) {
    if (error instanceof WeclawFailure) return { state: "unavailable", reason: error.reason ?? "unsupported-schema" };
    return { state: "unavailable", reason: /busy|locked/i.test(error instanceof Error ? error.message : "") ? "database-busy" : "unsupported-schema" };
  } finally { database?.close(); }
}

const homeContent = z.object({
  chatID: z.string().optional(), trace_id: z.string().optional(), sessionID: z.string().optional(),
  content: z.array(z.object({ parts: z.array(z.unknown()) })).optional(),
});
const textPart = z.object({ type: z.literal("text"), text: z.string() });

export function homeHistory(identity: DesktopChatIdentity, agentId: string, offset: number, limit: number) {
  const database = new DatabaseSync(homeFile(), { readOnly: true });
  try {
    database.exec("PRAGMA busy_timeout=1000; BEGIN");
    if (identity.env !== "pro" || !identity.uuid || !database.prepare("SELECT 1 FROM Chat WHERE Id=? AND TypeId=Id AND Uuid=?").get(agentId, identity.uuid)) {
      throw new WeclawFailure("Desktop chat does not belong to the connected account.", { reason: "target-mismatch", preflight: true });
    }
    const rows = database.prepare(`SELECT Id, Type, CreateTime, CASE WHEN length(Content)<=1048576 THEN Content END AS Content
      FROM ChatDetail WHERE ChatId=? AND Uuid=? AND Type IN (1,2)
      ORDER BY CreateTime DESC, Id DESC, Type DESC LIMIT ? OFFSET ?`).all(agentId, identity.uuid, limit + 1, offset);
    let omitted = 0;
    const messages = rows.slice(0, limit).reverse().flatMap(row => {
      try {
        const value = homeContent.parse(JSON.parse(String(row.Content)));
        if (value.chatID && value.chatID !== agentId) throw new Error("chat mismatch");
        const body = value.content?.flatMap(block => block.parts.flatMap(part => {
          const parsed = textPart.safeParse(part);
          return parsed.success ? [parsed.data.text] : [];
        })).join("\n");
        if (!body) { omitted++; return []; }
        return [{
          id: row.Id, role: row.Type === 1 ? "user" : "assistant", time: row.CreateTime,
          text: body.slice(0, 32000), truncated: body.length > 32000
        }];
      } catch { omitted++; return []; }
    });
    return { messages, omitted, nextOffset: rows.length > limit ? offset + limit : null, order: "latest-page-chronological", historySource: "desktop-home", readOnly: true };
  } finally { database.close(); }
}


export function homeTraceEvidence(identity: DesktopChatIdentity, agent: string, session: string, trace: string) {
  if (identity.env !== "pro") return;
  let database: DatabaseSync | undefined;
  try {
    database = new DatabaseSync(homeFile(), { readOnly: true });
    const row = database.prepare(`SELECT d.CreateTime FROM ChatDetail d JOIN Chat c ON c.Id=d.ChatId AND c.Uuid=d.Uuid
      WHERE c.Uuid=? AND c.Id=? AND c.TypeId=c.Id AND d.Type=2 AND
      CASE WHEN json_valid(d.Content) THEN json_extract(d.Content,'$.sessionID')=? AND json_extract(d.Content,'$.trace_id')=? END
      ORDER BY d.CreateTime DESC LIMIT 1`).get(identity.uuid, agent, session, trace);
    if (row) return { source: "desktop-history", observedAt: row.CreateTime, completion: "unverified" };
  } catch { return; }
  finally { database?.close(); }
}
