import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, realpathSync, statSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { homedir } from "node:os";
import { dirname, isAbsolute, join, resolve, win32 } from "node:path";
import { z } from "zod";
import { officeEnvironment } from "./cli.ts";
import { writeFileAtomic } from "../atomic.ts";
import { WeclawFailure } from "./weclaw-gateway.ts";

const COLUMNS = {
  session: ["id", "title", "directory", "time_created", "time_updated"],
  message: ["id", "session_id", "role", "parent_id", "finish", "error", "time_created", "time_completed"],
  part: ["id", "message_id", "type", "text"],
} as const;
const USER_VERSION = 1;
const anchorSchema = z.object({ version: z.literal(1), account: z.string().min(1).max(128), env: z.string().regex(/^[a-z0-9._-]{1,32}$/).optional(), sid: z.string().min(1).max(128), installPath: z.string().min(1).max(4096), profilePath: z.string().min(1).max(4096), databasePath: z.string().min(1).max(4096), dev: z.string(), ino: z.string(), birthtimeMs: z.number().nonnegative(), userVersion: z.union([z.literal(USER_VERSION), z.literal(0)]), uuid: z.string().min(1).max(128).optional(), sessions: z.array(z.string()).max(100000).optional(), verifiedAt: z.string().datetime() }).strict();

export interface HistoryAnchor {
  version: 1;
  account: string;
  env?: string;
  sid?: string;
  installPath: string;
  profilePath: string;
  databasePath: string;
  dev: string;
  ino: string;
  birthtimeMs: number;
  userVersion: number;
  uuid?: string;
  sessions?: string[];
  verifiedAt: string;
}

export function historyRoot(env: NodeJS.ProcessEnv = process.env): string {
  return join(env.USERPROFILE || homedir(), ".local", "share", "weclaw");
}

export function anchorPath(dataDir: string, account: string): string {
  const key = createHash("sha256").update(account.trim().toLowerCase()).digest("hex").slice(0, 32);
  return join(dataDir, "native-office", "weclaw", `${key}.json`);
}

function fileIdentity(file: string): { dev: string; ino: string; birthtimeMs: number } {
  const stat = statSync(file);
  return { dev: String(stat.dev), ino: String(stat.ino), birthtimeMs: stat.birthtimeMs };
}

function inside(root: string, target: string): boolean {
  const rel = win32.relative(root.toLowerCase(), target.toLowerCase());
  return rel === "" || (!rel.startsWith("..") && !isAbsolute(rel));
}

function osIdentity(): string {
  if (process.platform !== "win32") return `uid:${process.getuid?.()}`;
  const value = execFileSync(join(process.env.SystemRoot || "C:/Windows", "System32", "whoami.exe"), ["/user", "/fo", "csv", "/nh"], { encoding: "utf8", windowsHide: true, timeout: 2000, env: officeEnvironment() }).match(/S-\d-\d+(?:-\d+)+/i)?.[0];
  if (!value) throw new WeclawFailure("The current OS identity is unverified.", { reason: "offline-source-unverified" });
  return value;
}

function trustedRoot(source: NodeJS.ProcessEnv = process.env): string {
  const user = realpathSync(source.USERPROFILE || homedir()), root = realpathSync(historyRoot(source));
  if (!inside(user, root) || root.startsWith("\\\\")) throw new WeclawFailure("Saved history is outside the current user profile.", { reason: "offline-source-unverified" });
  return root;
}
const installIdentity = (file: string) => (existsSync(file) ? realpathSync(file) : resolve(file)).toLowerCase();

function contained(root: string, target: string): string {
  if (target.startsWith("\\\\") || target.includes("\0")) throw new WeclawFailure("Saved history is outside the verified profile.", { reason: "offline-source-unverified" });
  const rootReal = realpathSync(root);
  const targetReal = realpathSync(target);
  if (rootReal.startsWith("\\\\") || targetReal.startsWith("\\\\") || !inside(rootReal, targetReal)) throw new WeclawFailure("Saved history is outside the verified profile.", { reason: "offline-source-unverified" });
  return targetReal;
}

export function writeAnchor(dataDir: string, anchor: HistoryAnchor): void {
  const file = anchorPath(dataDir, anchor.account);
  mkdirSync(dirname(file), { recursive: true });
  writeFileAtomic(file, JSON.stringify({ ...anchor, version: 1 }), { mode: 0o600 });
}

export function readAnchor(dataDir: string, account: string, installPath?: string, environment?: string): HistoryAnchor {
  const file = anchorPath(dataDir, account);
  let parsed: HistoryAnchor;
  try { parsed = anchorSchema.parse(JSON.parse(readFileSync(file, "utf8"))); }
  catch { throw new WeclawFailure("Saved history has not been verified for this account.", { reason: "offline-source-unverified" }); }
  if (parsed.account.trim().toLowerCase() !== account.trim().toLowerCase() || parsed.sid !== osIdentity() || parsed.env !== environment || installPath && parsed.installPath !== installIdentity(installPath)) throw new WeclawFailure("Saved history has not been verified for this OS identity and binding.", { reason: "offline-source-unverified" });
  const profile = trustedRoot(), root = contained(profile, parsed.profilePath);
  if (parsed.userVersion === 0 && (!parsed.uuid || !parsed.sessions || parsed.env !== "pro")) throw new WeclawFailure("Missing saved identity.", { reason: "offline-source-unverified" });
  const expected = parsed.userVersion === 0 ? contained(profile, join(profile, "opencode")) : parsed.env ? contained(profile, join(profile, parsed.env)) : profile;
  if (root.toLowerCase() !== expected.toLowerCase()) throw new WeclawFailure("Saved history environment is unverified.", { reason: "offline-source-unverified" });
  const database = contained(root, parsed.databasePath);
  const identity = fileIdentity(database);
  if (identity.dev !== parsed.dev || identity.ino !== parsed.ino || identity.birthtimeMs !== parsed.birthtimeMs || identity.ino === "0") throw new WeclawFailure("The verified history database was replaced.", { reason: "source-changed" });
  return { ...parsed, profilePath: root, databasePath: database };
}

function columnNames(database: DatabaseSync, table: keyof typeof COLUMNS): string[] {
  return (database.prepare(`PRAGMA table_info(${table})`).all() as Array<{ name?: string }>).flatMap(row => typeof row.name === "string" ? [row.name] : []);
}

function assertSchema(database: DatabaseSync): void {
  const version = database.prepare("PRAGMA user_version").get() as { user_version?: number } | undefined;
  if (version?.user_version !== USER_VERSION) throw new WeclawFailure("Saved history schema is not a verified version.", { reason: "unsupported-schema" });
  for (const [table, expected] of Object.entries(COLUMNS) as Array<[keyof typeof COLUMNS, readonly string[]]>) {
    const actual = columnNames(database, table);
    if (actual.length !== expected.length || expected.some(name => !actual.includes(name))) throw new WeclawFailure("Saved history schema is not a verified version.", { reason: "unsupported-schema" });
  }
}

function openRead(file: string): DatabaseSync {
  try {
    const database = new DatabaseSync(file, { readOnly: true });
    database.exec("PRAGMA busy_timeout = 1000");
    return database;
  } catch (error) {
    const message = error instanceof Error ? error.message : "";
    if (/locked|busy/i.test(message)) throw new WeclawFailure("Saved history is busy.", { reason: "database-busy" });
    throw new WeclawFailure("Saved history could not be opened.", { reason: "unsupported-schema" });
  }
}

function busy(error: unknown): never {
  const message = error instanceof Error ? error.message : "";
  if (/locked|busy/i.test(message)) throw new WeclawFailure("Saved history is busy.", { reason: "database-busy" });
  if (error instanceof WeclawFailure) throw error;
  throw new WeclawFailure("Saved history schema is not a verified version.", { reason: "unsupported-schema" });
}

export interface SavedSession { id: string; title: string; directory: string; time?: { created: number; updated: number } }
export interface SavedMessage { id: string; role: "user" | "assistant"; parentId?: string; finish?: string; failed: boolean; time: { created: number; completed?: number }; text: string; truncated: boolean }

export function readSavedPage(file: string, input: { sessionId?: string; offset: number; limit: number }): { sessions?: SavedSession[]; messages?: SavedMessage[]; nextOffset: number | null; returned: number } {
  const database = openRead(file);
  try {
    database.exec("BEGIN");
    try {
      assertSchema(database);
      if (!input.sessionId) {
        const rows = database.prepare("SELECT id, title, directory, time_created, time_updated FROM session ORDER BY time_updated DESC, id DESC LIMIT ? OFFSET ?").all(input.limit + 1, input.offset) as Array<Record<string, unknown>>;
        const more = rows.length > input.limit;
        const page = rows.slice(0, input.limit).map(sessionRow);
        return { sessions: page, nextOffset: more ? input.offset + input.limit : null, returned: page.length };
      }
      if (!database.prepare("SELECT id FROM session WHERE id = ? LIMIT 1").get(input.sessionId)) throw new WeclawFailure("The selected saved session does not exist.", { preflight: true });
      const rows = database.prepare("SELECT id, session_id, role, parent_id, finish, error, time_created, time_completed FROM message WHERE session_id = ? ORDER BY time_created DESC, id DESC LIMIT ? OFFSET ?").all(input.sessionId, input.limit + 1, input.offset) as Array<Record<string, unknown>>;
      const more = rows.length > input.limit;
      const page = rows.slice(0, input.limit).reverse();
      const ids = page.map(row => String(row.id));
      const parts = ids.length ? database.prepare(`SELECT message_id, type, substr(text, 1, 32001) AS text FROM part WHERE message_id IN (${ids.map(() => "?").join(",")}) AND (type = 'text' OR type IS NULL) ORDER BY id LIMIT 501`).all(...ids) as Array<Record<string, unknown>> : [];
      if (parts.length > 500) throw new WeclawFailure("Saved history page is too large; reduce the message limit.");
      if (parts.some(part => part.type == null || (part.type === "text" && typeof part.text !== "string"))) throw new WeclawFailure("Saved history schema is not a verified version.", { reason: "unsupported-schema" });
      const text = new Map<string, string[]>();
      for (const part of parts) {
        if (part.type !== "text") continue;
        const list = text.get(String(part.message_id)) ?? [];
        list.push(String(part.text));
        text.set(String(part.message_id), list);
      }
      return { messages: page.map(row => messageRow(row, text)), nextOffset: more ? input.offset + input.limit : null, returned: page.length };
    } finally { database.exec("ROLLBACK"); }
  } catch (error) { busy(error); } finally { database.close(); }
}

function sessionRow(row: Record<string, unknown>): SavedSession {
  if (typeof row.id !== "string" || typeof row.directory !== "string" || typeof row.time_created !== "number" || typeof row.time_updated !== "number") throw new WeclawFailure("Saved history schema is not a verified version.", { reason: "unsupported-schema" });
  return { id: row.id, title: typeof row.title === "string" ? row.title : "", directory: row.directory, time: { created: row.time_created, updated: row.time_updated } };
}

function messageRow(row: Record<string, unknown>, text: Map<string, string[]>): SavedMessage {
  if (typeof row.id !== "string" || (row.role !== "user" && row.role !== "assistant") || typeof row.time_created !== "number") throw new WeclawFailure("Saved history schema is not a verified version.", { reason: "unsupported-schema" });
  const body = (text.get(row.id) ?? []).join("\n"), end = /[\uD800-\uDBFF]/.test(body[31_999] ?? "") ? 31_999 : 32_000;
  return {
    id: row.id, role: row.role, ...(typeof row.parent_id === "string" ? { parentId: row.parent_id } : {}),
    ...(typeof row.finish === "string" ? { finish: row.finish } : {}), failed: row.error != null,
    time: { created: row.time_created, ...(typeof row.time_completed === "number" ? { completed: row.time_completed } : {}) },
    text: body.slice(0, end), truncated: body.length > end,
  };
}

export function discoverHistoryFile(envName: string | undefined, source: NodeJS.ProcessEnv = process.env): string | undefined {
  if (envName && !/^[a-z0-9._-]{1,32}$/i.test(envName)) return undefined;
  try {
    const root = trustedRoot(source), file = envName ? join(root, envName, "opencode.db") : join(root, "opencode.db");
    contained(root, file);
    const database = openRead(file);
    try { assertSchema(database); } finally { database.close(); }
    return realpathSync(file);
  } catch { return undefined; }
}

export function anchorFromFile(input: { account: string; env?: string; installPath: string; databasePath: string; verifiedAt: string; uuid?: string; nativeSessions?: ReadonlyArray<{ id: string; directory: string }> }): HistoryAnchor {
  const root = trustedRoot();
  const databasePath = contained(root, input.databasePath);
  const profilePath = realpathSync(dirname(databasePath));
  const identity = fileIdentity(databasePath);
  if (input.nativeSessions) {
    if (!input.nativeSessions.length && !input.uuid) throw new WeclawFailure("Saved history cannot yet be linked to the online profile.", { reason: "offline-source-unverified" });
    const database = openRead(databasePath);
    try {
      database.exec("BEGIN");
      if (input.uuid) checkSharedSchema(database); else assertSchema(database);
      for (const session of input.nativeSessions.slice(0, 50)) {
        const row = database.prepare("SELECT directory FROM session WHERE id = ? LIMIT 1").get(session.id);
        if (typeof row?.directory !== "string" || row.directory.replaceAll("\\", "/").toLowerCase() !== session.directory.replaceAll("\\", "/").toLowerCase()) throw new WeclawFailure("Saved history does not match the verified online profile.", { reason: "offline-source-unverified" });
      }
    } finally { database.close(); }
  }
  if (identity.ino === "0") throw new WeclawFailure("Saved history could not be tied to one database.", { reason: "offline-source-unverified" });
  return { version: 1, account: input.account.trim().toLowerCase(), ...(input.env ? { env: input.env } : {}), sid: osIdentity(), installPath: installIdentity(input.installPath), profilePath, databasePath, ...identity, ...(input.uuid ? { userVersion: 0, uuid: input.uuid, sessions: input.nativeSessions?.map(row => row.id) } : { userVersion: USER_VERSION }), verifiedAt: input.verifiedAt };
}

export function sharedHistoryFile() {
  const file = join(historyRoot(), "opencode", "opencode.db");
  return existsSync(file) ? contained(trustedRoot(), file) : undefined;
}

function checkSharedSchema(database: DatabaseSync) {
  const required = {
    session: ["id", "directory", "title", "time_created", "time_updated", "model", "time_archived"],
    message: ["id", "session_id", "data", "time_created", "time_updated"],
    part: ["id", "message_id", "session_id", "time_created", "time_updated", "data"],
  };
  if (database.prepare("PRAGMA user_version").get()?.user_version !== 0) throw new WeclawFailure("Unexpected history version.", { reason: "unsupported-schema" });
  for (const table of ["session", "message", "part"] as const) {
    const actual = columnNames(database, table);
    if (required[table].some(key => !actual.includes(key))) throw new WeclawFailure("Unknown Desktop history columns.", { reason: "unsupported-schema" });
  }
}

const messageData = z.object({
  role: z.enum(["user", "assistant"]), parentID: z.string().optional(), finish: z.string().nullish(),
  error: z.unknown().optional(), time: z.object({ created: z.number(), completed: z.number().nullish() }),
  providerID: z.string().max(512).optional(), modelID: z.string().max(512).optional(),
  model: z.object({ providerID: z.string().max(512), modelID: z.string().max(512) }).optional(),
});
const savedText = z.object({ type: z.literal("text"), text: z.string() });

export function readSharedHistory(anchor: HistoryAnchor, link: { sessionId: string; directory: string }, offset: number, limit: number) {
  if (!anchor.uuid || !anchor.sessions?.includes(link.sessionId) || anchor.databasePath !== sharedHistoryFile()) throw new WeclawFailure("Session not verified for this account.", { reason: "offline-source-unverified" });
  const db = openRead(anchor.databasePath);
  try {
    db.exec("BEGIN");
    checkSharedSchema(db);
    const row = db.prepare("SELECT directory FROM session WHERE id=?").get(link.sessionId);
    if (row?.directory !== link.directory) throw new WeclawFailure("Saved directory changed.", { reason: "source-changed" });
    const rows = db.prepare("SELECT id, CASE WHEN length(data)<=1048576 THEN data END AS data FROM message WHERE session_id=? ORDER BY time_created DESC,id DESC LIMIT ? OFFSET ?").all(link.sessionId, limit + 1, offset);
    const parts = db.prepare("SELECT CASE WHEN length(data)<=1048576 THEN data END AS data FROM part WHERE session_id=? AND message_id=? ORDER BY time_created,id LIMIT 1001");
    let omitted = 0;
    const messages = rows.slice(0, limit).reverse().flatMap(item => {
      let data;
      try { data = messageData.parse(JSON.parse(String(item.data))); }
      catch { omitted++; return []; }
      let text = "", count = 0, truncated = false;
      for (const part of parts.iterate(link.sessionId, item.id!)) {
        if (++count > 1000 || text.length >= 32000) { truncated = true; break; }
        try {
          if (!part.data) throw new Error("Oversize part");
          const value = savedText.safeParse(JSON.parse(String(part.data)));
          if (value.success) text += (text ? "\n" : "") + value.data.text;
        } catch { omitted++; }
      }
      return [{
        id: item.id, role: data.role, time: data.time, parentID: data.parentID, finish: data.finish, failed: Boolean(data.error),
        ...(data.role === "assistant" && data.providerID && data.modelID ? { actualModel: data.providerID + ":" + data.modelID } : {}),
        ...(data.role === "user" && data.model ? { requestedModel: data.model.providerID + ":" + data.model.modelID } : {}),
        text: text.slice(0, 32000), truncated: truncated || text.length > 32000
      }];
    });
    return { messages, omitted, nextOffset: rows.length > limit ? offset + limit : null, order: "latest-page-chronological", historySource: "saved-engine" };
  } catch (error) { return busy(error); }
  finally { db.close(); }
}
