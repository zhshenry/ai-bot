import { randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import type { WelinkMailOwner } from "../../shared/welink-mail.ts";
import { decryptBrowserState, encryptBrowserState } from "../secret-cipher.ts";
import type { WelinkBinding } from "./welink-auth.ts";
import { mailHash } from "./welink-mail-store.ts";

export type MailLocator = { source: string; itemId: string; changeKey?: string };
export type MailCardDetails = {
  to?: string[]; cc?: string[]; attachments: { name: string; size: number }[]; incomplete: boolean;
};
type Body = { capturedAt: number } & ({ kind: "im"; text: string } | { kind: "mail"; locator: MailLocator; text?: string; details?: MailCardDetails; queryId?: string });
const lifetime = 7 * 86400_000;
export const accountKey = (binding: WelinkBinding) => mailHash([binding.account, binding.executable]);
const scope = (binding: WelinkBinding, owner: WelinkMailOwner) => mailHash([accountKey(binding), owner.botId, owner.threadId, owner.turnId]);

export class WelinkBodies {
  private db?: DatabaseSync;
  private key = "";
  private readonly dir: string;
  private readonly now: () => number;
  private readonly limit: number;
  constructor(dataDir: string, now = Date.now, limit = 100 * 1024 * 1024) {
    this.dir = join(dataDir, "native-office"); this.now = now; this.limit = limit;
  }
  private open() {
    if (this.db) return this.db;
    mkdirSync(this.dir, { recursive: true });
    const file = join(this.dir, "welink-bodies.sqlite"), secret = join(this.dir, "welink-bodies.key");
    if (!existsSync(secret) && !existsSync(file)) writeFileSync(secret, randomBytes(32).toString("hex"), { flag: "wx", mode: 0o600 });
    this.key = readFileSync(secret, "utf8").trim();
    if (!/^[a-f0-9]{64}$/.test(this.key)) throw new Error("Invalid WeLink cache key");
    const db = new DatabaseSync(file);
    try {
      db.exec(`PRAGMA secure_delete=ON;
        CREATE TABLE IF NOT EXISTS bodies (id TEXT PRIMARY KEY, account TEXT NOT NULL, created INTEGER NOT NULL, data BLOB NOT NULL);
        CREATE INDEX IF NOT EXISTS bodies_age ON bodies(created);
        CREATE INDEX IF NOT EXISTS bodies_account ON bodies(account, created)`);
      this.db = db; return db;
    } catch (error) { db.close(); throw error; }
  }
  prune() {
    try {
      if (this.db || existsSync(join(this.dir, "welink-bodies.sqlite"))) this.open().prepare("DELETE FROM bodies WHERE created <= ?").run(this.now() - lifetime);
    } catch { /* Reads independently enforce expiration. */ }
  }
  clear() {
    if (this.db || existsSync(join(this.dir, "welink-bodies.sqlite"))) this.open().exec("DELETE FROM bodies");
  }
  close() { this.db?.close(); this.db = undefined; this.key = ""; }
  put(binding: WelinkBinding, owner: WelinkMailOwner, body: Body, replace?: string) {
    try {
      const db = this.open(), account = accountKey(binding), context = scope(binding, owner);
      const id = replace ?? "wb_" + mailHash([this.key, context, body]).slice(0, 32);
      const data = encryptBrowserState(JSON.stringify(body), this.key + context + id);
      if (data.length > this.limit || body.capturedAt <= this.now() - lifetime) return;
      db.exec("BEGIN IMMEDIATE");
      try {
        if (replace) {
          if (!db.prepare("UPDATE bodies SET data=? WHERE id=? AND account=? AND created=?").run(data, id, account, body.capturedAt).changes) throw new Error("Expired WeLink content");
        } else db.prepare("INSERT OR IGNORE INTO bodies VALUES (?,?,?,?)").run(id, account, body.capturedAt, data);
        const total = db.prepare("SELECT SUM(length(data)) AS bytes FROM bodies WHERE account=?").get(account);
        if (Number(total?.bytes) > this.limit) db.prepare(`DELETE FROM bodies WHERE id IN
          (SELECT id FROM (SELECT id, SUM(length(data)) OVER (ORDER BY created DESC, rowid DESC) AS bytes
            FROM bodies WHERE account=?) WHERE bytes>?)`).run(account, this.limit);
        db.exec("COMMIT"); return id;
      } catch (error) { db.exec("ROLLBACK"); throw error; }
    } catch { return undefined; }
  }
  get(binding: WelinkBinding, owner: WelinkMailOwner, id: string): Body | undefined {
    if (!/^wb_[a-f0-9]{32}$/.test(id)) return;
    try {
      const row = this.open().prepare("SELECT data FROM bodies WHERE id=? AND account=? AND created>?").get(id, accountKey(binding), this.now() - lifetime);
      if (!row || !(row.data instanceof Uint8Array)) return;
      const body: Body = JSON.parse(decryptBrowserState(Buffer.from(row.data), this.key + scope(binding, owner) + id));
      return body.capturedAt > this.now() - lifetime ? body : undefined;
    } catch { return undefined; }
  }
}

export function referencesWelinkBody(output: string | undefined, key: string, field: "bodyKey" | "queryId" | "nextCursor" = "bodyKey") {
  if (!output?.includes(key)) return false;
  let value: unknown = output;
  for (let depth = 0; depth < 5; depth++) {
    if (typeof value === "string") { try { value = JSON.parse(value); } catch { return false; } }
    if (!value || typeof value !== "object" || "isError" in value && value.isError === true || "ok" in value && value.ok === false) return false;
    if ("kind" in value) {
      if (field === "nextCursor") return (value.kind === "welink-messages" || value.kind === "welink-mail-messages") && "nextCursor" in value && value.nextCursor === key;
      if (field === "queryId") return (value.kind === "welink-messages" || value.kind === "welink-mail-messages") && "queryId" in value && value.queryId === key;
      if (value.kind === "welink-message" || value.kind === "welink-mail-message") return "bodyKey" in value && value.bodyKey === key;
      return (value.kind === "welink-messages" || value.kind === "welink-mail-messages") && "items" in value && Array.isArray(value.items) && value.items.some(item => item?.bodyKey === key);
    }
    if ("result" in value) value = value.result;
    else if ("content" in value && Array.isArray(value.content) && value.content.length === 1 && value.content[0]?.type === "text") value = value.content[0].text;
    else return false;
  }
  return false;
}

export function segment(text: string, offset: number, capturedAt: number) {
  if (!Number.isSafeInteger(offset) || offset < 0 || offset > text.length || /[\uDC00-\uDFFF]/.test(text.charAt(offset))) return;
  let end = Math.min(offset + 2000, text.length);
  if (/[\uDC00-\uDFFF]/.test(text.charAt(end))) end--;
  return { text: text.slice(offset, end), offset, nextOffset: end < text.length ? end : null, textLength: text.length, capturedAt };
}
