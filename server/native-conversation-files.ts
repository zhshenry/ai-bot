import { closeSync, lstatSync, openSync, readdirSync, readFileSync, readSync, realpathSync, statSync } from "node:fs";
import { basename, isAbsolute, join, relative, sep } from "node:path";
import type { NativeConversation, NativeConversationQuery, NativeHistory } from "./native-conversations.ts";
import { mappedSessionTitle, nativeSessionTitleFields } from "./native-session-mapping.ts";

const MAX_FILE = 32 * 1024 * 1024;
const messageText = (content: unknown): string => typeof content === "string" ? content
  : Array.isArray(content) ? content.filter(part => ["text","input_text","output_text"].includes(part?.type) && typeof part.text === "string").map(part => part.text).join("\n") : "";

function inside(root: string, file: string): string {
  const path = realpathSync(file), rel = relative(realpathSync(root), path);
  if (!rel || rel === ".." || rel.startsWith(`..${sep}`) || isAbsolute(rel)) throw new Error("The native conversation is outside this connection's history directory.");
  return path;
}

export const nativeHistoryPath = (home: string, file: string) => inside(join(home, "sessions"), file);

function files(root: string): string[] {
  const result: string[] = [];
  const visit = (directory: string, depth: number) => {
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      if (result.length >= 10_000) throw new Error("There are too many native sessions to browse. Narrow the native history directory.");
      if (entry.isSymbolicLink()) continue;
      const file = join(directory, entry.name);
      if (entry.isFile() && entry.name.endsWith(".jsonl")) result.push(file);
      else if (entry.isDirectory() && depth && entry.name !== "subagents") visit(file, depth - 1);
    }
  };
  try { visit(root, 1); } catch (error) { if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error; }
  return result.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs || a.localeCompare(b));
}

function records(root: string, file: string, metadataOnly: boolean): any[] {
  const path = inside(root, file), size = statSync(path).size;
  let content: string;
  if (metadataOnly && size > 128 * 1024) {
    const fd = openSync(path, "r"), head = Buffer.alloc(64 * 1024), tail = Buffer.alloc(64 * 1024);
    try {
      const h = readSync(fd, head, 0, head.length, 0), t = readSync(fd, tail, 0, tail.length, size - tail.length);
      content = `${head.subarray(0, h).toString().split("\n").slice(0, -1).join("\n")}\n${tail.subarray(0, t).toString().split("\n").slice(1).join("\n")}`;
    } finally { closeSync(fd); }
  } else {
    if (size > MAX_FILE) throw new Error("This native transcript is too large to read safely. Read it in its original application.");
    content = readFileSync(path, "utf8");
  }
  const lines = content.split("\n");
  return lines.flatMap((line, index) => {
    if (!line.trim()) return [];
    try { return [JSON.parse(line)]; }
    catch { if (index === lines.length - 1 && !content.endsWith("\n")) return []; throw new Error("The native transcript contains invalid JSON."); }
  });
}

type FileDriver = "claudeAgent" | "piAgent" | "qoderCnAgent" | "workbuddyCodeAgent";
function transcript(kind:FileDriver,root:string,file:string,metadataOnly:boolean,titleFields?:readonly string[]):any[] {
  const raw = records(root,file,metadataOnly);
  if (kind === "claudeAgent" || kind === "piAgent") return raw;
  const rows=raw.filter(row=>row && row.providerData?.skipRun !== true && row.message?.providerData?.skipRun !== true && !row.isMeta);
  for (const row of rows) {
    if (row.type === "workspace-directories" && Array.isArray(row.directories)) row.cwd = row.directories[0];
    if (row.type === "message" && ["user","assistant"].includes(row.message?.role)) row.type=row.message.role;
    if (row.type==="user" || row.type==="assistant") row.message ??= {content:row.content};
  }
  const summary=rows.findLast(row=>row.type==="summary" && (row.summary || mappedSessionTitle(row,titleFields)));
  const metadata=summary ?? rows.findLast(row=>row.type==="ai-title");
  const title=summary?.summary || mappedSessionTitle(metadata,titleFields) || metadata?.title;
  if(typeof title === "string" && title.trim()) rows.push({type:"custom-title",customTitle:title});
  return rows;
}

function describe(kind: FileDriver, file: string, rows: any[], titleFields?: readonly string[]): NativeConversation {
  const header = rows.find(row => row.type === "session");
  const cwd = kind === "piAgent" ? header?.cwd : rows.find(row => typeof row.cwd === "string")?.cwd;
  const id = kind === "piAgent" ? realpathSync(file) : basename(file, ".jsonl");
  if (typeof cwd !== "string" || !isAbsolute(cwd) || !id || (kind === "claudeAgent" && rows.some(row => row.sessionId && row.sessionId !== id))) {
    throw new Error("The native transcript does not identify one project and session.");
  }
  let model: string | undefined, modelProvider: string | undefined;
  for (const row of rows) {
    if (kind === "piAgent" && row.type === "model_change" && typeof row.provider === "string" && typeof row.modelId === "string") {
      modelProvider = row.provider; model = `${row.provider}/${row.modelId}`;
    } else if (kind !== "piAgent" && row.type==="runtime-config" && typeof row.model==="string") model = row.model;
    else if (kind !== "piAgent" && row.type === "assistant" && typeof row.message?.model === "string" && row.message.model !== "<synthetic>") model = row.message.model;
  }
  const first = rows.find(row => row.type === "user" && messageText(row.message?.content) || row.type === "message" && row.message?.role === "user");
  const title = rows.filter(row => row.type === "custom-title" || row.type === "session_info").at(-1);
  return { id, cwd, title: String(mappedSessionTitle(title, titleFields) || title?.customTitle || title?.name || messageText(first?.message?.content) || id).slice(0, 500),
    model, modelProvider, status: "notLoaded", ephemeral: false, updatedAt: statSync(file).mtimeMs };
}

function pageOffset(cursor: string | undefined): number {
  if (cursor === undefined) return 0;
  if (!/^\d{1,8}$/.test(cursor)) throw new Error("Invalid native history cursor.");
  return Number(cursor);
}

export function readNativeFiles(kind: FileDriver, home: string, query: NativeConversationQuery, signal: AbortSignal): NativeHistory {
  signal.throwIfAborted();
  const titleFields = query.action === "list" || query.action === "read" ? nativeSessionTitleFields(query.application) : undefined;
  const root = join(home, kind === "piAgent" ? "sessions" : "projects"), limit = Math.max(1, Math.min(50, Math.trunc(query.limit || 20)));
  const offset = pageOffset(query.cursor);
  if (query.action === "list") {
    const paths = files(root), threads = paths.slice(offset, offset + limit).map(file => {
      signal.throwIfAborted();
      const thread = describe(kind, file, transcript(kind, root, file, true, titleFields), titleFields);
      return kind === "piAgent" ? { ...thread, model: undefined, modelProvider: undefined } : thread;
    });
    return { threads, nextCursor: offset + limit < paths.length ? String(offset + limit) : null };
  }
  if (!query.threadId) throw new Error("Choose the exact conversation ID from the list.");
  const file = kind === "piAgent" ? query.threadId : files(root).find(path => basename(path, ".jsonl") === query.threadId);
  if (!file || !isAbsolute(file) || lstatSync(file).isSymbolicLink()) throw new Error("The native conversation was not found in this connection.");
  const rows = transcript(kind, root, file, false, titleFields);
  let selected = rows;
  if (kind === "piAgent") {
    const entries = new Map(rows.filter(row => typeof row.id === "string" && row.type !== "session").map(row => [row.id, row]));
    selected = []; let row = rows.filter(item => entries.has(item.id)).at(-1); const visited = new Set<string>();
    while (row) {
      if (visited.has(row.id)) throw new Error("The native session contains a cyclic history branch.");
      visited.add(row.id); selected.push(row); row = entries.get(row.parentId);
    }
    selected.reverse();
  }
  const thread = describe(kind, file, kind === "piAgent" ? [rows[0], ...selected] : selected, titleFields);
  if (thread.id !== query.threadId) throw new Error("The native conversation ID does not match.");
  if (query.action === "inspect") return { thread };
  const messages = selected.flatMap((row, index) => {
    const role = kind === "piAgent" && row.type === "message" ? row.message?.role : row.type;
    if (role !== "user" && role !== "assistant") return [];
    const text = messageText(row.message?.content);
    return text ? [{ id: String(row.uuid || row.id || index), role, text }] : [];
  }).reverse();
  const chunk = messages.slice(offset, offset + limit);
  return { thread, turns: chunk.map(message => ({ id: message.id, messages: [{ role: message.role, text: message.text.slice(0, 16_000) }] })),
    nextCursor: offset + limit < messages.length ? String(offset + limit) : null, truncated: chunk.some(message => message.text.length > 16_000) };
}
