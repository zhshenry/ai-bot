import { existsSync, readFileSync, statSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "../atomic.ts";
import { decryptBrowserState, encryptBrowserState } from "../secret-cipher.ts";
import { workspaceVaultKey } from "../vault-key.ts";
import { runAdapter } from "../connector-packages/adapter.ts";
import { z } from "zod";
import type { CodeAIApi, CodeAISession } from "./codeai-api.ts";

export type CodeAIPage = { sessionId?: string; projectPath?: string; offset: number; limit: number };
type History = Awaited<ReturnType<CodeAIApi["messages"]>>;
type Snapshot = { revision: string; botId: string; at: number } & (
  { kind: "list"; rows: ReturnType<typeof chat>[]; total: number } |
  { kind: "read"; id: string; project: string; messages: History["messages"]; total: number }
);
const maxBytes = 4 * 1024 * 1024;
const lifetime = 7 * 86400_000;
const titleFields = z.array(z.enum(["summary", "name"])).min(1).max(2).default(["summary", "name"]);
function chats(sessions: CodeAISession[]) {
  const fields = titleFields.parse(runAdapter("codeai-desktop", "titleFields", null));
  return sessions.map(session => chat(session, fields));
}
function chat(session: CodeAISession, fields: ("summary" | "name")[]) {
  const title = fields.map(key => session[key]).find(Boolean) || session.id;
  return { sessionId: session.id, projectPath: session.projectPath!, title: title.slice(0, 300), model: session.model,
    engine: session.agentProvider ?? null, updatedAt: session.updatedAt, status: "unknown" };
}
export function codeAIList(sessions: CodeAISession[], { offset, limit }: CodeAIPage) {
  return { sessions: chats(sessions.slice(offset, offset + limit)), total: sessions.length,
    nextOffset: offset + limit < sessions.length ? offset + limit : null, untrusted: true, offline: false as const };
}

export class CodeAIHistory {
  private readonly dataDir: string;
  private readonly file: string;
  constructor(dataDir: string) {
    this.dataDir = dataDir;
    this.file = join(dataDir, "codeai-history.enc");
  }
  clear() {
    if (existsSync(this.file)) unlinkSync(this.file);
  }
  private load(key: string, revision: string): Snapshot[] {
    if (!existsSync(this.file) || statSync(this.file).size > maxBytes) return [];
    const rows: Snapshot[] = JSON.parse(decryptBrowserState(readFileSync(this.file), key));
    return rows.filter(row => row.revision === revision && row.at <= Date.now() && Date.now() - row.at < lifetime);
  }
  remember(revision: string, botId: string, sessions: CodeAISession[], args: CodeAIPage, history?: History) {
    if (args.offset) return;
    try {
      const secret = workspaceVaultKey(this.dataDir, false);
      if (!secret) return;
      const key = "codeai-history:" + secret;
      const current: Snapshot = { revision, botId, at: Date.now(), ...(history
        ? { kind: "read" as const, id: args.sessionId!, project: args.projectPath!, messages: history.messages, total: history.total }
        : { kind: "list" as const, rows: chats(sessions.slice(0, 500)), total: sessions.length }) };
      const rows = this.load(key, revision).filter(row => {
        if (row.botId !== botId) return true;
        if (row.kind === "list") return current.kind !== "list";
        return row.id !== args.sessionId && sessions.some(s => s.id === row.id && s.projectPath === row.project);
      });
      const parts: string[] = [];
      let size = 32;
      for (const row of [current, ...rows.slice(0, 39)]) {
        const value = JSON.stringify(row), bytes = Buffer.byteLength(value) + 1;
        if (size + bytes > maxBytes) continue;
        size += bytes; parts.push(value);
      }
      writeFileAtomic(this.file, encryptBrowserState("[" + parts.join(",") + "]", key), { mode: 0o600 });
    } catch { /* A locked workspace or an unavailable cache must not invalidate a verified online read. */ }
  }
  read(revision: string, botId: string, args: CodeAIPage) {
    try {
      const secret = workspaceVaultKey(this.dataDir, false);
      if (!secret) return;
      const row = this.load("codeai-history:" + secret, revision).find(item => item.botId === botId &&
        (item.kind === "list" ? !args.sessionId : item.id === args.sessionId && item.project === args.projectPath));
      if (!row) return;
      const meta = { offline: true as const, asOf: new Date(row.at).toISOString(), untrusted: true, status: "unknown",
        instruction: "Saved snapshot only. Report the capture time and missing coverage. Current status is unknown." };
      const { offset, limit } = args;
      if (row.kind === "list") {
        if (offset >= row.rows.length && offset < row.total) return;
        return { ...meta, sessions: row.rows.slice(offset, offset + limit), total: row.total, partial: row.total > row.rows.length,
          nextOffset: offset + limit < row.rows.length ? offset + limit : null };
      }
      if (offset >= row.messages.length && offset < row.total) return;
      const end = Math.max(0, row.messages.length - offset);
      return { ...meta, sessionId: row.id, projectPath: row.project, messages: row.messages.slice(Math.max(0, end - limit), end),
        total: row.total, partial: row.total > row.messages.length || row.messages.some(message => message.truncated),
        nextOffset: end > limit ? offset + limit : null, order: "latest-page-chronological" };
    } catch { return; }
  }
}
