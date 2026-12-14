import { existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { z } from "zod";
import type { WorkBuddyCheckin } from "../../shared/workbuddy.ts";
import { writeFileAtomic } from "../atomic.ts";
import { WorkBuddyError } from "../desktop-apps/workbuddy-api.ts";

const entrySchema = z.object({ account: z.string(), period: z.string().regex(/^\d{4}-\d{2}-\d{2}$/), state: z.enum(["pending", "claimed"]), reward: z.number().finite().nonnegative().nullable(), attributed: z.boolean() }).strict();
type Entry = z.infer<typeof entrySchema>;
const ledgerSchema = z.object({ version: z.literal(1), entries: z.record(z.string(), entrySchema) }).strict();

export class CheckinLedger {
  private readonly operations = new Map<string, Promise<unknown>>();
  private readonly file: string;
  private readonly provider: string;
  constructor(file: string, provider = "workbuddy") { this.file = file; this.provider = provider; }
  private read(): Record<string, Entry> {
    try { return existsSync(this.file) ? ledgerSchema.parse(JSON.parse(readFileSync(this.file, "utf8"))).entries : {}; }
    catch { throw new WorkBuddyError("storage"); }
  }
  private save(key: string, entry: Entry): void {
    try { const entries = this.read(); entries[key] = entry; mkdirSync(dirname(this.file), { recursive: true }); writeFileAtomic(this.file, JSON.stringify({ version: 1, entries }, null, 2)); }
    catch { throw new WorkBuddyError("storage"); }
  }
  private key(account: string, period: string): string { return JSON.stringify([this.provider, account, "daily-checkin", period]); }
  async run(account: string, signal: AbortSignal, action: () => Promise<WorkBuddyCheckin>): Promise<WorkBuddyCheckin> {
    const previous = this.operations.get(account) ?? Promise.resolve();
    const next = previous.catch(() => {}).then(() => { signal.throwIfAborted(); return action(); });
    this.operations.set(account, next);
    try { return await next; } finally { if (this.operations.get(account) === next) this.operations.delete(account); }
  }
  inspect(value: WorkBuddyCheckin): WorkBuddyCheckin {
    const entry = this.read()[this.key(value.account, value.period)];
    if (!entry || value.status === "claimed") return value;
    return { ...value, status: "pending", reward: null, claimedThisRequest: false };
  }
  async claim(initial: WorkBuddyCheckin, signal: AbortSignal, assertCurrent: () => void, submit: () => Promise<{ reward: number | null; confirmed: boolean }>, check: () => Promise<WorkBuddyCheckin>): Promise<WorkBuddyCheckin> {
    const key = this.key(initial.account, initial.period), prior = this.read()[key];
    if (initial.status !== "ready" || prior) return this.inspect(initial);
    signal.throwIfAborted(); assertCurrent();
    this.save(key, { account: initial.account, period: initial.period, state: "pending", reward: null, attributed: false });
    let receipt: { reward: number | null; confirmed: boolean } | undefined;
    try { receipt = await submit(); } catch { /* A prepared POST may have reached the provider; only a read can recover it. */ }
    if (receipt?.confirmed) this.save(key, { account: initial.account, period: initial.period, state: "claimed", reward: receipt.reward, attributed: true });
    if (signal.aborted) throw signal.reason;
    let verified: WorkBuddyCheckin | undefined;
    try { verified = await check(); } catch { /* The durable attempt remains pending unless a receipt proved completion. */ }
    if (verified && (verified.account !== initial.account || verified.period !== initial.period)) return { ...initial, status: "pending", reward: null, claimedThisRequest: false };
    if (verified?.status === "claimed") {
      const result = { ...verified, reward: receipt?.confirmed ? receipt.reward : null, claimedThisRequest: receipt?.confirmed === true };
      this.save(key, { account: initial.account, period: initial.period, state: "claimed", reward: result.reward, attributed: result.claimedThisRequest });
      return result;
    }
    if (!verified && receipt?.confirmed) return { ...initial, status: "claimed", reward: receipt.reward, claimedThisRequest: true };
    return { ...initial, status: "pending", reward: null, claimedThisRequest: false };
  }
}
