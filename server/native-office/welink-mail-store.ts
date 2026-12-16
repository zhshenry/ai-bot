import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync } from "node:fs";
import { isAbsolute, join, relative } from "node:path";
import { z } from "zod";
import { writeFileAtomic } from "../atomic.ts";
import type { WelinkMailOwner } from "../../shared/welink-mail.ts";
import { WelinkMailError } from "./welink-mail-data.ts";

export const mailHash = (value: unknown) => createHash("sha256").update(JSON.stringify(value)).digest("hex");
export const mailRef = () => `wm_${randomBytes(16).toString("hex")}`;
const state = z.enum(["submitting", "cli-reported-success", "rejected", "unknown"]);
const record = z.object({ version: z.literal(1), id: z.string().regex(/^wm_[a-f0-9]{32}$/), key: z.string().regex(/^[a-f0-9]{64}$/), source: z.string(), botId: z.string(), threadId: z.string(), turnId: z.string(), inputHash: z.string(), to: z.array(z.string()), cc: z.array(z.string()), bcc: z.array(z.string()), subjectHash: z.string(), bodyHash: z.string(), state, startedAt: z.number(), finishedAt: z.number().optional(), receipt: z.object({ exitCode: z.number().nullable(), started: z.boolean(), timedOut: z.boolean(), cancelled: z.boolean(), truncated: z.boolean(), successText: z.boolean(), stderrPresent: z.boolean() }).optional() }).strict();
export type MailOperation = z.infer<typeof record>;

const readRecord = z.object({
  at: z.number(), operation: z.enum(["list", "get", "folders"]), code: z.string().regex(/^[a-z_]{1,50}$/),
  exitCode: z.number().nullable(), stdoutJson: z.boolean(), stderr: z.enum(["none", "rate_limit_retry", "other"]),
  retried: z.boolean(), lastSuccessAt: z.number().optional(), lastFailureAt: z.number().optional(),
});
export class WelinkMailStore {
  private readonly directory: string;
  private readonly dataDir: string;
  private readonly active = new Map<string, Promise<MailOperation>>();
  constructor(dataDir: string) {
    if (!isAbsolute(dataDir)) throw new WelinkMailError("storage_unavailable");
    mkdirSync(dataDir, { recursive: true }); this.dataDir = realpathSync(dataDir);
    this.directory = join(this.dataDir, "welink-mail"); this.root();
  }
  root() {
    mkdirSync(this.directory, { recursive: true, mode: 0o700 });
    const canonical = realpathSync(this.directory), path = relative(this.dataDir, canonical);
    if (!path || path.startsWith("..") || isAbsolute(path) || canonical.startsWith("\\\\")) throw new WelinkMailError("storage_unavailable");
    return canonical;
  }
  staging() {
    const directory = join(this.dataDir, "cache", "welink-mail"); mkdirSync(directory, { recursive: true, mode: 0o700 });
    const canonical = realpathSync(directory), path = relative(this.dataDir, canonical);
    if (!path || path.startsWith("..") || isAbsolute(path) || canonical.startsWith("\\\\")) throw new WelinkMailError("storage_unavailable");
    return canonical;
  }
  private save(file: string, value: unknown) { writeFileAtomic(join(this.root(), file), JSON.stringify(value) + "\n", { mode: 0o600 }); }
  observe(source: { key: string; revision: string; account: string; build: string; cliVersion: string | null; mailbox: string | null; capabilities: unknown }) {
    this.save(`binding-${mailHash(source.key)}.json`, { version: 1, ...source, observedAt: Date.now() });
  }
  lastRead(source: string) {
    try {
      return readRecord.parse(JSON.parse(readFileSync(join(this.staging(), `read-${mailHash(source)}.json`), "utf8")));
    } catch { return undefined; }
  }
  recordRead(source: string, entry: z.infer<typeof readRecord>) {
    const previous = this.lastRead(source);
    const value = { ...entry, lastSuccessAt: entry.code === "ok" ? entry.at : previous?.lastSuccessAt,
      lastFailureAt: entry.code !== "ok" ? entry.at : previous?.lastFailureAt };
    try { writeFileAtomic(join(this.staging(), `read-${mailHash(source)}.json`), JSON.stringify(value), { mode: 0o600 }); }
    catch { /* Optional diagnostics cannot invalidate an otherwise successful mailbox read. */ }
  }
  private records(): MailOperation[] {
    try { return readdirSync(this.root()).filter(file => /^operation-[a-f0-9]{64}\.json$/.test(file)).map(file => { const row = record.parse(JSON.parse(readFileSync(join(this.root(), file), "utf8"))); if (file !== `operation-${row.key}.json`) throw new WelinkMailError("storage_unavailable"); return row; }); }
    catch { throw new WelinkMailError("storage_unavailable"); }
  }
  list(owner: WelinkMailOwner, source: string, limit: number) {
    return this.records().filter(row => row.source === source && row.botId === owner.botId && row.threadId === owner.threadId).sort((a, b) => b.startedAt - a.startedAt).slice(0, limit).map(row => ({ ...row, state: row.state === "submitting" && !this.active.has(row.key) ? "unknown" : row.state, completion: "unverified", providerMessageId: null }));
  }
  async submit(owner: WelinkMailOwner, source: string, input: { to: string[]; cc: string[]; bcc: string[]; subject: string; text: string }, invoke: () => Promise<Pick<MailOperation, "state" | "receipt">>): Promise<MailOperation> {
    const frozen = structuredClone(input), inputHash = mailHash(frozen), key = mailHash([owner.botId, owner.threadId, owner.turnId, source, inputHash]);
    const pending = this.active.get(key); if (pending) return pending;
    const file = `operation-${key}.json`;
    if (existsSync(join(this.root(), file))) {
      let previous: MailOperation;
      try { previous = record.parse(JSON.parse(readFileSync(join(this.root(), file), "utf8"))); } catch { throw new WelinkMailError("storage_unavailable"); }
      if (previous.key !== key || previous.inputHash !== inputHash || previous.source !== source || previous.botId !== owner.botId || previous.threadId !== owner.threadId) throw new WelinkMailError("storage_unavailable");
      return { ...previous, state: previous.state === "submitting" ? "unknown" : previous.state };
    }
    if (this.records().some(row => row.source === source && row.inputHash === inputHash && ["submitting", "unknown"].includes(row.state))) throw new WelinkMailError("unresolved_submission");
    const entry: MailOperation = { version: 1, id: mailRef(), key, source, botId: owner.botId, threadId: owner.threadId, turnId: owner.turnId, inputHash, to: frozen.to, cc: frozen.cc, bcc: frozen.bcc, subjectHash: mailHash(frozen.subject), bodyHash: mailHash(frozen.text), state: "submitting", startedAt: Date.now() };
    try { this.save(file, entry); } catch { throw new WelinkMailError("storage_unavailable"); }
    const operation = Promise.resolve().then(invoke).then(result => ({ ...entry, ...result, finishedAt: Date.now() }), () => ({ ...entry, state: "unknown" as const, finishedAt: Date.now() })).then(result => { try { this.save(file, result); return result; } catch { return { ...entry, state: "unknown" as const }; } });
    this.active.set(key, operation);
    try { return await operation; } finally { this.active.delete(key); }
  }
}
