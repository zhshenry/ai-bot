import { closeSync, existsSync, lstatSync, openSync, readFileSync, readSync, realpathSync, statSync } from "node:fs";
import { createHash } from "node:crypto";
import { homedir } from "node:os";
import { isAbsolute, join, relative, sep } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { z } from "zod";
import { discoverDesktopApp } from "./discovery.ts";
import { runAdapter } from "../connector-packages/adapter.ts";
import { mappedSessionTitle, nativeSessionTitleFields } from "../native-session-mapping.ts";
import type { WorkBuddyLocalStatus } from "../../shared/workbuddy-local.ts";

export class WorkBuddyHistoryError extends Error {
  readonly problem: NonNullable<WorkBuddyLocalStatus["problem"]>;
  constructor(problem: NonNullable<WorkBuddyLocalStatus["problem"]>) { super(`WorkBuddy local: ${problem}`); this.problem = problem; }
}
export interface WorkBuddyHistorySource { profile: string; authFile: string; installation: string }
export function workBuddyHistorySource(): WorkBuddyHistorySource {
  const installation = discoverDesktopApp("workbuddy-desktop").installations[0]?.executable;
  if (!installation) throw new WorkBuddyHistoryError("offline");
  const home = process.env.USERPROFILE || homedir();
  return { profile: join(home, ".workbuddy"), installation, authFile: join(process.env.LOCALAPPDATA || join(home, "AppData", "Local"), "CodeBuddyExtension", "Data", "Public", "auth", "workbuddy-desktop.info") };
}
const segment = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,159}$/);
const rowSchema = z.object({ id: segment, cwd: z.string().min(1), user_id: z.string(), title: z.string().nullish(), custom_title: z.string().nullish(), model: z.string().nullish(), status: z.string(), updated_at: z.number() });
export type WorkBuddyHistoryRow = z.infer<typeof rowSchema>;
function fileInside(root: string, file: string): string {
  if (lstatSync(file).isSymbolicLink()) throw new WorkBuddyHistoryError("history");
  const path = realpathSync(file), rel = relative(realpathSync(root), path);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new WorkBuddyHistoryError("history");
  return path;
}
export function workBuddyHistoryIdentity(source: WorkBuddyHistorySource) {
  try {
    if (!statSync(source.profile).isDirectory() || statSync(source.authFile).size > 1024 * 1024 || lstatSync(source.authFile).isSymbolicLink() || existsSync(`${source.authFile}.logged-out`)) throw new WorkBuddyHistoryError("account");
    const value = z.object({ account: z.object({ uid: segment, enterpriseId: z.string().optional(), type: z.string().optional() }) }).parse(JSON.parse(readFileSync(source.authFile, "utf8")));
    const account = value.account.uid, profile = realpathSync(source.profile);
    fileInside(profile, join(profile, "workbuddy.db"));
    return { account, identity: createHash("sha256").update(JSON.stringify([source.installation, profile, realpathSync(source.authFile), account, value.account.enterpriseId ?? "", value.account.type ?? ""])).digest("hex") };
  } catch (error) { if (error instanceof WorkBuddyHistoryError) throw error; throw new WorkBuddyHistoryError("account"); }
}
export function workBuddyHistoryList(source: WorkBuddyHistorySource, account: string, display = false) {
  const fields = display ? nativeSessionTitleFields("workbuddy-desktop") : undefined;
  const file = fileInside(source.profile, join(source.profile, "workbuddy.db"));
  const db = new DatabaseSync(file, { readOnly: true, enableForeignKeyConstraints: false });
  try {
    db.exec("PRAGMA query_only = ON; PRAGMA busy_timeout = 500");
    const original = ["title", "custom_title"];
    const titles = fields ? db.prepare("PRAGMA table_info(sessions)").all().map(row => row.name)
      .filter(key => typeof key === "string" && (original.includes(key) || fields.includes(key))) : original;
    const select = ["id", "cwd", "user_id", ...titles, "model", "status", "updated_at"].join(",");
    return db.prepare(`SELECT ${select} FROM sessions WHERE user_id = ? AND deleted_at IS NULL AND COALESCE(is_background_automation,0) = 0 AND COALESCE(is_playground,0) = 0 AND COALESCE(source_mode,'local') NOT IN ('cloud','remote') ORDER BY updated_at DESC,id LIMIT 100000`).all(account)
      .map(row => ({ ...rowSchema.parse(row), displayTitle: mappedSessionTitle(row, fields)?.slice(0, 300) })).filter(row => /^[a-z]:[\\/]/i.test(row.cwd));
  } finally { db.close(); }
}
export function workBuddyProjectKey(cwd: string): string {
  const normalized = cwd.replace(/[/\\:]/g, "-").replace(/^-+|-+$/g, "").replace(/-+/g, "-");
  if (Buffer.byteLength(normalized) <= 255) return normalized;
  let hash = 5381; for (const byte of Buffer.from(normalized)) hash = (hash * 33 ^ byte) | 0;
  let prefix = ""; for (const char of normalized) { if (Buffer.byteLength(prefix + char) > 180) break; prefix += char; }
  return `${prefix}-${(hash >>> 0).toString(36)}`;
}
function historyPath(source: WorkBuddyHistorySource, account: string, row: WorkBuddyHistoryRow): string {
  const roots = [source.profile, join(source.profile, `user-${account}-personal`)];
  const canonical = (() => { try { return realpathSync(row.cwd); } catch { return row.cwd; } })();
  for (const root of roots) for (const key of new Set([workBuddyProjectKey(canonical), workBuddyProjectKey(row.cwd)])) {
    const project = join(root, "projects", key), direct = join(project, `${row.id}.jsonl`);
    if (existsSync(direct)) return fileInside(source.profile, direct);
    const alias = join(project, `${row.id}.acp-session.json`);
    if (!existsSync(alias)) continue;
    const file = fileInside(source.profile, alias); if (statSync(file).size > 4096) throw new WorkBuddyHistoryError("history");
    const id = segment.parse(z.object({ acpSessionId: segment }).parse(JSON.parse(readFileSync(file, "utf8"))).acpSessionId);
    const target = join(project, `${id}.jsonl`); if (existsSync(target)) return fileInside(source.profile, target);
  }
  throw new WorkBuddyHistoryError("history");
}
const cursorSchema = z.object({ id: segment, end: z.number().int().nonnegative(), size: z.number().int().nonnegative(), mtime: z.number(), inode: z.string() }).strict();
const messageLayouts = z.array(z.enum(["direct", "nested", "nestedByRole"])).min(1).max(3).default(["direct", "nestedByRole"]);
export function workBuddyHistoryRead(source: WorkBuddyHistorySource, account: string, row: WorkBuddyHistoryRow, cursor: string | undefined, limit: number) {
  const layouts = messageLayouts.parse(runAdapter("workbuddy-desktop", "messageLayouts", null));
  const file = historyPath(source, account, row), stat = statSync(file), inode = String(stat.ino);
  let end = stat.size;
  if (cursor) {
    const page = cursorSchema.parse(JSON.parse(Buffer.from(cursor, "base64url").toString("utf8")));
    if (page.id !== row.id || page.size !== stat.size || page.mtime !== stat.mtimeMs || page.inode !== inode || page.end > stat.size) throw new WorkBuddyHistoryError("changed"); end = page.end;
  }
  const start = Math.max(0, end - 2 * 1024 * 1024), buffer = Buffer.alloc(end - start), fd = openSync(file, "r");
  try { if (readSync(fd, buffer, 0, buffer.length, start) !== buffer.length) throw new WorkBuddyHistoryError("changed"); }
  finally { closeSync(fd); }
  const aligned = start ? buffer.indexOf(10) + 1 : 0, last = buffer.lastIndexOf(10);
  if (start && aligned === 0 || last < aligned && end > start) throw new WorkBuddyHistoryError("history");
  const lines = buffer.subarray(aligned, last + 1).toString("utf8").split("\n"), messages: Array<{ role: string; text: string; truncated: boolean; offset: number }> = [];
  let offset = start + aligned;
  for (const line of lines) {
    const position = offset; offset += Buffer.byteLength(line) + 1; if (!line.trim()) continue;
    const value = JSON.parse(line);
    const message = layouts.map(layout => {
      if (layout === "nestedByRole") return value.type === value.message?.role ? value.message : null;
      if (value.type !== "message") return null;
      if (layout === "nested" && value.role !== undefined) return null;
      return layout === "direct" ? value : value.message;
    }).find(item => item && ["user", "assistant"].includes(item.role));
    if (!message) continue;
    const content: unknown = message.content;
    const text = typeof content === "string" ? content : Array.isArray(content) ? content.filter(part => part?.type === "text" && typeof part.text === "string").map(part => part.text).join("\n") : "";
    if (text.trim()) messages.push({ role: message.role, text: text.slice(0, 32000), truncated: text.length > 32000, offset: position });
  }
  const selected = messages.slice(-limit), nextEnd = selected[0]?.offset ?? start + aligned;
  const after = statSync(file); if (after.size !== stat.size || after.mtimeMs !== stat.mtimeMs || after.ino !== stat.ino) throw new WorkBuddyHistoryError("changed");
  return { sessionId: row.id, projectPath: row.cwd, model: row.model, messages: selected.map(({ offset: _offset, ...message }) => message),
    nextCursor: nextEnd > 0 ? Buffer.from(JSON.stringify({ id: row.id, end: nextEnd, size: stat.size, mtime: stat.mtimeMs, inode })).toString("base64url") : null,
    untrusted: true, projection: "saved-user-assistant-text", mayContainAlternateBranches: true, includesAttachments: false, includesReasoning: false };
}
