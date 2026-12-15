import { realpathSync } from "node:fs";
import { homedir } from "node:os";
import { isAbsolute, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { sameBoundAccount } from "./meeting-content.ts";
import { WeclawFailure, type WeclawReason } from "./weclaw-gateway.ts";

export interface DesktopChat { agentId: string; title: string | null; projectId: string | null }
export type ChatRegistry = { state: "verified"; chats: DesktopChat[] } | { state: "unverified" | "unavailable"; reason: WeclawReason };
export interface DesktopChatIdentity { account: string; env: string; uuid: string }

export function desktopChatMetadata(agentId: string | undefined, registry: ChatRegistry) {
  const chat = registry.state === "verified" ? registry.chats.find(row => row.agentId === agentId) : undefined;
  return { ...(chat?.title !== undefined && chat.title !== null ? { title: chat.title } : {}), titleSource: chat?.title !== undefined && chat.title !== null ? "desktop" : "engine", desktopVisibility: chat ? "registered" : agentId && registry.state === "verified" ? "pending" : "unverified" };
}

export function readWeclawChatRegistry(env: string | undefined, account: string, identity?: DesktopChatIdentity): ChatRegistry {
  if (!identity) return { state: "unverified", reason: "chat-identity-unverified" };
  if (!sameBoundAccount(account, identity.account) || env !== identity.env) throw new WeclawFailure("Desktop Chat identity changed.", { reason: "account-mismatch", preflight: true });
  if (env !== "pro" || !identity.uuid || identity.uuid.length > 128 || /\s/u.test(identity.uuid) || [...identity.uuid].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127)) return { state: "unverified", reason: "chat-identity-unverified" };
  let database: DatabaseSync | undefined;
  try {
    const user = realpathSync(process.env.USERPROFILE || homedir());
    const roaming = realpathSync(process.env.APPDATA || join(user, "AppData", "Roaming"));
    const file = realpathSync(join(roaming, "weclaw-desktop", "sqlite", "pro", "home.sqlite"));
    for (const [base, target] of [[user, roaming], [roaming, file]]) {
      const path = relative(base!, target!);
      if (path === ".." || path.startsWith(`..${process.platform === "win32" ? "\\" : "/"}`) || isAbsolute(path) || target!.startsWith("\\\\")) return { state: "unavailable", reason: "offline-source-unverified" };
    }
    database = new DatabaseSync(file, { readOnly: true }); database.exec("PRAGMA busy_timeout = 1000; BEGIN");
    const version = database.prepare("PRAGMA user_version").get();
    const columns = database.prepare("PRAGMA table_info(Chat)").all();
    if (version?.user_version !== 0 || !["Id", "Uuid", "Title", "CreateTime", "EndTime", "Answer", "IsTop", "Type", "TypeId", "ProjectId", "CreatedFrom", "ChatMode"].every(name => columns.some(row => row.name === name)) || columns.find(row => row.name === "Id")?.pk !== 1 || columns.find(row => row.name === "Uuid")?.pk !== 2) return { state: "unavailable", reason: "unsupported-schema" };
    const rows = database.prepare('SELECT "Id", "Title", "TypeId", "ProjectId" FROM "Chat" WHERE "Uuid" = ? AND "Id" = "TypeId" ORDER BY "Id" LIMIT 100001').all(identity.uuid);
    if (rows.length > 100000) return { state: "unavailable", reason: "unsupported-schema" };
    const chat = z.object({ agentId: z.string().regex(/^[a-zA-Z0-9._-]{1,128}$/), title: z.string().max(1000).nullable(), projectId: z.string().max(128).nullable() });
    const chats = z.array(chat).parse(rows.map(row => ({ agentId: row.Id, title: row.Title, projectId: row.ProjectId })));
    return { state: "verified", chats };
  } catch (error) {
    if (error instanceof WeclawFailure) throw error;
    return { state: "unavailable", reason: /busy|locked/i.test(error instanceof Error ? error.message : "") ? "database-busy" : "unsupported-schema" };
  } finally { database?.close(); }
}
