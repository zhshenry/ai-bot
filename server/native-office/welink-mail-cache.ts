import type { WelinkMailOwner } from "../../shared/welink-mail.ts";
import { mailHash, mailRef } from "./welink-mail-store.ts";
import { WelinkMailError, type MailSummary, parseMailDetail } from "./welink-mail-data.ts";

export type MailDetail = ReturnType<typeof parseMailDetail>;
export interface MailQuery { folder: string; from?: string; subject?: string; start?: string; end?: string; isRead?: boolean; hasAttachments?: boolean; query?: string; limit: number }
export interface MailSnapshot { query: MailQuery; queryId: string; capturedAt: number; nativeOffset: number; seen: string[]; pages: MailPage[]; reason: string; ended: boolean }
export interface MailPage { refs: string[]; cursorAfter: string[]; startCursor: string; nextCursor: string | null }
type Cached = { scope: string; expiresAt: number; bytes: number; kind: "message" | "snapshot" | "cursor" | "attachment" | "folder"; value: unknown };
export interface CachedMessage { summary: MailSummary; version: string; detail?: MailDetail; attachmentRefs?: string[] }
const TTL = 10 * 60_000, MAX_BYTES = 16 * 1024 * 1024;
export class WelinkMailCache {
  private readonly entries = new Map<string, Cached>();
  private readonly queries = new Map<string, string>();
  private readonly messageRefs = new Map<string, string>();
  private readonly now: () => number;
  constructor(now: () => number = Date.now) { this.now = now; }
  scope(owner: WelinkMailOwner, source: string) { return mailHash([source, owner.botId, owner.threadId]); }
  clear() { this.entries.clear(); this.queries.clear(); this.messageRefs.clear(); }
  put(scope: string, kind: Cached["kind"], value: unknown, expiresAt = this.now() + TTL): string {
    const bytes = Buffer.byteLength(JSON.stringify(value)); if (bytes > 8 * 1024 * 1024) throw new WelinkMailError("result_too_large");
    for (const [key, entry] of this.entries) if (entry.expiresAt <= this.now()) this.entries.delete(key);
    const ref = mailRef(); this.entries.set(ref, { scope, kind, value, expiresAt, bytes });
    let total = [...this.entries.values()].reduce((sum, entry) => sum + entry.bytes, 0);
    for (const [key, entry] of this.entries) { if (total <= MAX_BYTES && this.entries.size <= 4096) break; total -= entry.bytes; this.entries.delete(key); }
    return ref;
  }
  get<T>(scope: string, kind: Cached["kind"], ref: string): T {
    const entry = this.entries.get(ref);
    if (!entry || entry.scope !== scope || entry.kind !== kind || entry.expiresAt <= this.now()) throw new WelinkMailError("reference_expired");
    return entry.value as T;
  }
  update(scope: string, ref: string, value: unknown) {
    const entry = this.entries.get(ref); if (!entry || entry.scope !== scope || entry.expiresAt <= this.now()) throw new WelinkMailError("reference_expired");
    const bytes = Buffer.byteLength(JSON.stringify(value)); if (bytes > 8 * 1024 * 1024) throw new WelinkMailError("result_too_large");
    entry.value = value; entry.bytes = bytes;
    if ([...this.entries.values()].reduce((sum, row) => sum + row.bytes, 0) > MAX_BYTES) { this.clear(); throw new WelinkMailError("result_too_large"); }
  }
  query(scope: string, query: MailQuery, refresh: boolean): { ref: string; value: MailSnapshot } {
    const key = mailHash([scope, query]), previous = this.queries.get(key);
    if (previous && !refresh) { try { return { ref: previous, value: this.get<MailSnapshot>(scope, "snapshot", previous) }; } catch {} }
    const value: MailSnapshot = { query, queryId: mailRef(), capturedAt: this.now(), nativeOffset: 0, seen: [], pages: [], reason: "more-messages", ended: false };
    const ref = this.put(scope, "snapshot", value); this.queries.set(key, ref);
    if (this.queries.size > 256) this.queries.delete(this.queries.keys().next().value!);
    return { ref, value };
  }
  cursor(scope: string, snapshot: string, page: number, offset: number) { return this.put(scope, "cursor", { snapshot, page, offset }); }
  addPage(scope: string, snapshotRef: string, snapshot: MailSnapshot, messages: MailSummary[], hasMore?: boolean) {
    const pageIndex = snapshot.pages.length, refs: string[] = [];
    for (const summary of messages) if (!snapshot.seen.includes(summary.itemId)) {
      snapshot.seen.push(summary.itemId); const key = mailHash([scope, summary]), previous = this.messageRefs.get(key);
      let ref: string | undefined;
      if (previous) { try { this.get(scope, "message", previous); ref = previous; if (!summary.changeKey) this.update(scope, ref, { summary, version: mailHash(summary) } satisfies CachedMessage); } catch {} }
      ref ??= this.put(scope, "message", { summary, version: mailHash(summary) } satisfies CachedMessage);
      this.messageRefs.set(key, ref); if (this.messageRefs.size > 2048) this.messageRefs.delete(this.messageRefs.keys().next().value!); refs.push(ref);
    }
    snapshot.nativeOffset += messages.length;
    snapshot.ended = hasMore === false || messages.length < snapshot.query.limit || snapshot.nativeOffset >= 500 || messages.length > 0 && refs.length === 0;
    snapshot.reason = messages.length > 0 && refs.length === 0 ? "repeated-page" : snapshot.nativeOffset >= 500 ? "page-limit" : snapshot.ended ? "list-end-observed" : "more-messages";
    const startCursor = this.cursor(scope, snapshotRef, pageIndex, 0), nextCursor = snapshot.ended ? null : this.cursor(scope, snapshotRef, pageIndex + 1, 0);
    const cursorAfter = refs.map((_, index) => index + 1 === refs.length && nextCursor ? nextCursor : this.cursor(scope, snapshotRef, pageIndex, index + 1));
    snapshot.pages.push({ refs, cursorAfter, startCursor, nextCursor }); this.update(scope, snapshotRef, snapshot);
    return snapshot.pages[pageIndex]!;
  }
  preview(scope: string, ref: string) {
    const { summary: item, version } = this.get<CachedMessage>(scope, "message", ref);
    const from = typeof item.from === "string" ? item.from.slice(0, 200) : item.from ? { name: item.from.name?.slice(0, 200), address: item.from.address ?? item.from.emailAddress ?? null } : null;
    return { id: ref, ref, version, bodyVersionVerified: Boolean(item.changeKey), subject: item.subject.slice(0, 200), subjectTruncated: item.subject.length > 200, from: item.fromEmail ? { name: typeof from === "string" ? from : from?.name, address: item.fromEmail } : from, to: item.displayTo ? [item.displayTo.slice(0, 200)] : undefined, cc: item.displayCc ? [item.displayCc.slice(0, 200)] : undefined, conversationId: item.conversationId ? mailHash(item.conversationId) : undefined, time: item.dateTimeReceived ? Date.parse(item.dateTimeReceived) : null, isRead: item.isRead ?? null, hasAttachments: item.hasAttachments ?? null, preview: (item.bodyPreview ?? "").slice(0, 200) };
  }
}
