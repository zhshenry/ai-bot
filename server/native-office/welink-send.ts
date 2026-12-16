import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { welinkSendFields, type WelinkSendReceipt, type WelinkSendState, type WelinkObservation } from "../../shared/welink-send.ts";
import type { WelinkMailOwner } from "../../shared/welink-mail.ts";
import type { officeRunner } from "./cli.ts";
import { officeFailure } from "./errors.ts";
import { callWelink } from "./tools.ts";
import type { WelinkAuth, WelinkBinding } from "./welink-auth.ts";
import { mailHash } from "./welink-mail-store.ts";
import { parseWelinkMessages } from "./welink-message-data.ts";

type Runner = Pick<ReturnType<typeof officeRunner>, "run">;
type Context = { binding: WelinkBinding; runner: Runner; auth?: WelinkAuth; allowed: (name: string, args: unknown) => boolean };
type Entry = { state: WelinkSendState; started: number; time: number; observation: WelinkObservation | null; checked: number | null; duplicate: number };

function key(binding: WelinkBinding, owner: WelinkMailOwner, requestId: string, fields: ReturnType<typeof welinkSendFields>) {
  const scope = [binding.account, binding.executable, owner.botId, owner.threadId, owner.turnId];
  return { id: mailHash([...scope, requestId]), fingerprint: mailHash([...scope, fields]) };
}

export function sendResult(state: WelinkSendState, extra: { operationId?: string; duplicate?: boolean; code?: string } = {}) {
  const instruction = state === "cli_reported_success" ? "WeLink CLI reported success. Do not claim delivery or read status."
    : state === "unknown" || state === "sending" ? "Submission may have occurred. Use the original card to check history. A match is only a clue."
    : extra.duplicate ? "Duplicate blocked. Refer to the original request." : state === "rejected" ? "WeLink rejected the request." : "No send started. Verify the target, account and permission.";
  return { isError: state !== "cli_reported_success", content: [{ type: "text", text: JSON.stringify({
    kind: "welink-send", outcome: state, ...extra, retryable: false, instruction: instruction + " Never automatically resend.",
  }) }] };
}

export class WelinkSends {
  private readonly db: DatabaseSync;
  private readonly active = new Set<string>();
  constructor(dataDir: string) {
    const dir = join(dataDir, "native-office");
    mkdirSync(dir, { recursive: true });
    this.db = new DatabaseSync(join(dir, "welink-sends.sqlite"));
    this.db.exec(`CREATE TABLE IF NOT EXISTS sends (
      id TEXT PRIMARY KEY, fingerprint TEXT NOT NULL, state TEXT NOT NULL, started INTEGER NOT NULL, time INTEGER NOT NULL,
      duplicate INTEGER NOT NULL DEFAULT 0, observation TEXT, checked INTEGER);
      CREATE UNIQUE INDEX IF NOT EXISTS sends_once ON sends(fingerprint) WHERE duplicate=0;`);
  }
  close() { this.db.close(); }

  private entry(id: string, fingerprint: string) {
    const row = this.db.prepare("SELECT state,started,time,duplicate,observation,checked FROM sends WHERE id=? AND fingerprint=?").get(id, fingerprint) as Entry | undefined;
    if (row?.state === "sending" && !this.active.has(id)) row.state = "unknown";
    return row;
  }

  async submit(ctx: Context, owner: WelinkMailOwner, requestId: string, input: unknown, signal: AbortSignal) {
    const fields = welinkSendFields(input);
    const { id, fingerprint } = key(ctx.binding, owner, requestId, fields);
    const now = Date.now();
    const insert = this.db.prepare("INSERT OR IGNORE INTO sends(id,fingerprint,state,started,time,duplicate) VALUES(?,?,?,?,?,?)");
    if (!insert.run(id, fingerprint, "sending", now, now, 0).changes) {
      const previous = this.entry(id, fingerprint);
      if (!previous) insert.run(id, fingerprint, "not_started", now, now, 1);
      return sendResult(previous?.state ?? "not_started", { operationId: id, duplicate: true });
    }
    this.active.add(id);
    let started = false, state: WelinkSendState = "not_started", code: string | undefined;
    const allowed = () => ctx.allowed("WELINK_WRITE", input);
    try {
      if (!fields || !allowed()) throw new Error("IM send not permitted");
      await ctx.auth?.ready(signal);
      const answer = await callWelink(ctx.runner, ctx.binding.account, "WELINK_WRITE", input, signal, ctx.auth, () => {
        if (!allowed()) throw new Error("IM send not permitted");
        this.db.prepare("UPDATE sends SET started=? WHERE id=?").run(Date.now(), id);
        started = true;
      });
      const outcome = "outcome" in answer && answer.outcome;
      state = !allowed() || signal.aborted ? "unknown" : outcome === "confirmed" ? "cli_reported_success" : outcome === "rejected" ? "rejected" : "unknown";
    } catch (error) {
      code = officeFailure(error, "WELINK_WRITE").code;
      state = started ? "unknown" : "not_started";
    } finally { this.active.delete(id); }
    try { this.db.prepare("UPDATE sends SET state=?,time=? WHERE id=?").run(state, Date.now(), id); }
    catch { return sendResult("unknown", { operationId: id }); }
    return sendResult(state, { operationId: id, code });
  }

  async receipt(ctx: Context, owner: WelinkMailOwner, requestId: string, input: unknown, check: boolean, signal: AbortSignal): Promise<WelinkSendReceipt | undefined> {
    const fields = welinkSendFields(input);
    const { id, fingerprint } = key(ctx.binding, owner, requestId, fields);
    const row = this.entry(id, fingerprint);
    if (!row || !ctx.allowed("WELINK_WRITE", input)) return;
    const receipt: WelinkSendReceipt = { state: row.state, time: row.time, account: ctx.binding.account, duplicate: Boolean(row.duplicate) };
    if (row.observation && row.checked) { receipt.observation = row.observation; receipt.checkedAt = row.checked; }
    if (!check || row.state !== "unknown" || !fields) return receipt;
    const query = { service: "im", subcommand: "query-history-message", args: [fields.group ? "--group-id" : "--user-account", fields.recipient, "--query-count", "50"] };
    const assert = () => {
      if (!ctx.allowed("WELINK_WRITE", input) || !ctx.allowed("WELINK_READ", query)) throw new Error("History not permitted");
    };
    try {
      assert();
      await ctx.auth?.ready(signal);
      const page = await callWelink(ctx.runner, ctx.binding.account, "WELINK_READ", query, signal, ctx.auth, assert);
      assert();
      if (!("output" in page) || !page.output || page.partial) throw new Error("Incomplete history");
      const found = parseWelinkMessages(page.output).items.some(item =>
        item.sender.toLowerCase() === ctx.binding.account.toLowerCase() && item.time >= row.started - 5000 &&
        item.time <= row.time + 60_000 && /^(text|text_msg)$/i.test(item.contentType) && item.text === fields.text);
      receipt.observation = found ? "matched" : "missing";
      receipt.checkedAt = Date.now();
      this.db.prepare("UPDATE sends SET observation=?,checked=? WHERE id=?").run(receipt.observation, receipt.checkedAt, id);
    } catch { receipt.observation = "unavailable"; }
    return receipt;
  }
}
