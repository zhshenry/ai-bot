import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

import { writeFileAtomic } from "./atomic.ts";
import { localUpgrades } from "./local-upgrades.ts";
import { isMemoryDate, parseMemoryEntries } from "./memory-entries.ts";
import { flushMemoryJournal, JOURNAL_DIR, readMemoryJournal, type MemoryJournalEntry } from "./memory-journal.ts";
import { automaticReceipt, protectedRule } from "./memory-write-policy.ts";
import { commitReview, reviewCandidates, reviewPaths, safeReviewDoc, without } from "./memory-review.ts";
import { hashMemoryText, MemoryStoreError, readMemoryDoc, type MemoryDoc } from "./memory-store.ts";

const batches = [
  { dir: join(JOURNAL_DIR, "private-cleanup-v1"), load: localUpgrades.memoryV1, second: false },
  { dir: join(JOURNAL_DIR, "private-cleanup-v2"), load: localUpgrades.memoryV2, second: true },
];
const retention = 30 * 86_400_000;
const receipt = z.object({
  id: z.string().uuid(), expires: z.number(),
  pending: z.boolean(),
  files: z.array(z.object({ path: z.string(), before: z.string(), lines: z.array(z.number().int().nonnegative()) })),
});
type Bot = { id: string; name: string };

function file(dir: string, id: string) {
  if (!/^[\w-]{1,128}$/.test(id)) throw new Error("Invalid Bot id");
  return join(dir, "bot-" + id + ".json");
}

function save(path: string, data: unknown) {
  writeFileAtomic(path, JSON.stringify(data), { mode: 0o600 });
}

function snapshot(body: string, bot: Bot, bots: readonly Bot[]) {
  const name = body.match(/^(?:\d{4}-\d\d-\d\d )?用户(?:已)?(?:把|将)(?:我(?:（总BOT \/ Chief of Staff）)?|总BOT|这个 ?Bot)的(?:显示)?名(?:称|字)?(?:改为|改成|改名为)「([^」]+)」。?$/u)?.[1]
    ?? body.match(/^The (?:Bot|assistant) was renamed to ([^.,]+)\.?$/u)?.[1];
  if (name) return name === bot.name;
  if (body === bot.name + " 这名助理的名称按 Person 的决定改为「" + bot.name + "」。") return true;
  const pair = /^The robot list now contains both ([^.,]+) and ([^.,]+)\.$/u.exec(body);
  if (pair && bots.length === 2 && pair[1] !== pair[2]) {
    return bots.some(b => b.name === pair[1]) && bots.some(b => b.name === pair[2]);
  }
  return body === "当前 Bot 名称为「" + bot.name + "」。" || body === "当前 Bot 的显示名为「" + bot.name + "」。";
}

// A dated prefix survives hand edits. Only trust additions proven by an unbroken chain of capture snapshots.
export function captured(doc: MemoryDoc, journal: MemoryJournalEntry[], cutoff: number, second: boolean) {
  const raw = new Set<string>();
  let after = doc.text;
  for (const row of journal) {
    if (row.path !== doc.path) continue;
    const capture = row.actor === "upkeep" && row.via === "capture";
    const cleanup = second && row.actor === "upkeep" && row.via === "upgrade" && !row.added;
    if (!row.canRevert || !(capture || cleanup) || row.afterHash !== hashMemoryText(after)) break;
    const before = row.before ?? "";
    if (row.beforeHash !== (row.before === null ? null : hashMemoryText(before))) break;
    if (capture && row.at <= cutoff) {
      const previous = new Set(before.split(/\r?\n/));
      for (const line of after.split(/\r?\n/)) if (!previous.has(line)) raw.add(line);
    }
    after = before;
  }
  return raw;
}

function plan(bot: Bot, bots: readonly Bot[], cutoff: number, second: boolean) {
  const journal = readMemoryJournal(bot.id, 500).filter(row => row.botId === bot.id);
  const files: z.infer<typeof receipt>["files"] = [];
  let bytes = 0;
  const available = reviewPaths(bot.id);
  for (const path of new Set(journal.filter(row => row.actor === "upkeep" && row.via === "capture").map(row => row.path))) {
    if (!available.has(path)) continue;
    const doc = readMemoryDoc(bot.id, path);
    if (!doc.exists || !safeReviewDoc(doc)) continue;
    const auto = captured(doc, journal, cutoff, second);
    if (!auto.size) continue;
    const allowed = reviewCandidates(doc.text);
    const seen = new Set<string>();
    const lines: number[] = [];
    for (const entry of parseMemoryEntries(doc.text)) {
      if (!allowed.has(entry.line) || !auto.has(entry.raw) || !isMemoryDate(entry.date) ||
          !entry.prefix.includes(" · from ") || entry.until || entry.raw !== entry.prefix + entry.body) continue;
      const duplicate = seen.has(entry.raw);
      const remove = second
        ? automaticReceipt(entry.body) || (duplicate && !protectedRule(entry.body))
        : duplicate || snapshot(entry.body, bot, bots);
      if (remove) lines.push(entry.line);
      seen.add(entry.raw);
    }
    if (!lines.length) continue;
    bytes += Buffer.byteLength(doc.text);
    if (bytes > 7 * 1024 * 1024) break;
    files.push({ path, before: doc.text, lines });
  }
  return files;
}

function change({ path, before, lines }: z.infer<typeof receipt>["files"][number]) {
  const doc = { path, text: before, hash: hashMemoryText(before), exists: true };
  const next = without(doc, new Set(lines));
  if (!safeReviewDoc(doc) || !safeReviewDoc({ ...doc, text: next })) throw new Error("Unsafe memory snapshot");
  return { doc, next };
}

function readReceipt(id: string, path: string, now: number) {
  if (!existsSync(path)) return;
  const data: unknown = JSON.parse(readFileSync(path, "utf8"));
  if (!data) return;
  const saved = receipt.parse(data);
  if (saved.expires <= now) return null;
  if (saved.pending) {
    saved.files = saved.files.filter(f => readMemoryDoc(id, f.path).text !== f.before);
    if (!saved.files.length) return null;
  }
  return saved;
}

function latestReceipt(id: string) {
  for (const { dir } of [...batches].reverse()) {
    const path = file(dir, id);
    const saved = readReceipt(id, path, Date.now());
    if (saved) return { path, saved };
  }
}

export function memoryUpgradeStatus(id: string) {
  try {
    const saved = latestReceipt(id)?.saved;
    if (saved) return { id: saved.id, expires: saved.expires, removed: saved.files.reduce((n, f) => n + f.lines.length, 0) };
  } catch {}
}

export function undoMemoryUpgrade(id: string, token: string) {
  const latest = latestReceipt(id);
  const conflict = () => new MemoryStoreError("conflict", 409, "Memory changed since upgrade");
  if (!latest || latest.saved.id !== token) throw conflict();
  const { saved, path } = latest;
  const available = reviewPaths(id);
  const changes = saved.files.flatMap(f => {
    if (!available.delete(f.path)) throw conflict();
    const { next } = change(f);
    const doc = readMemoryDoc(id, f.path);
    if (!doc.exists) throw conflict();
    if (doc.text === f.before) return [];
    const suffix = doc.text.slice(next.length);
    if (suffix && (!next || !next.endsWith("\n") || !f.before.endsWith("\n"))) throw conflict();
    if (!doc.text.startsWith(next)) throw conflict();
    const restored = f.before + suffix;
    if (!safeReviewDoc({ ...doc, text: restored })) throw conflict();
    return [{ doc, next: restored }];
  });
  commitReview(id, changes, "upgrade-undo");
  save(path, null);
}

export function forgetMemoryUpgrade(id: string) {
  for (const { dir } of batches) rmSync(file(dir, id), { force: true });
}

function startBatch({ dir, load, second }: typeof batches[number], bots: readonly Bot[], now: number, log: (line: string) => void) {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const batch = load(join(dir, "cohort.json"), () => ({ cutoff: now, ids: bots.map(bot => bot.id) }), log);
  const expires = new Map<string, number>();
  function processBot(bot: Bot, roster: readonly Bot[], time: number, eligible: (bot: Bot) => boolean) {
    const path = file(dir, bot.id);
    if (existsSync(path)) {
      const saved = readReceipt(bot.id, path, time);
      if (saved) expires.set(bot.id, saved.expires);
      else {
        if (saved === null) save(path, null);
        expires.delete(bot.id);
      }
    } else {
      if (!eligible(bot)) return false;
      const files = plan(bot, roster, batch.data.cutoff, second);
      const changes = files.map(change);
      if (files.length) {
        const saved = { id: randomUUID(), expires: time + retention, files, pending: true };
        save(path, saved);
        expires.set(bot.id, saved.expires);
        commitReview(bot.id, changes, "upgrade");
        save(path, { ...saved, pending: false });
      } else save(path, null);
    }
    return true;
  }
  const run = async (roster: readonly Bot[], time: number, eligible: (bot: Bot) => boolean, cancelled: () => boolean) => {
    if (!batch.pending.size && !expires.size) return;
    for (const bot of roster) {
      if (cancelled()) return;
      if (batch.pending.has(bot.id)) await flushMemoryJournal(bot.id);
      if (cancelled()) return;
      if (batch.attempt(bot.id, () => processBot(bot, roster, time, eligible))) {
        await new Promise<void>(resolve => setImmediate(resolve));
      } else if ((expires.get(bot.id) ?? Infinity) <= time) {
        try {
          const path = file(dir, bot.id);
          if (readReceipt(bot.id, path, time) === null) save(path, null);
          expires.delete(bot.id);
        } catch (error) {
          log(`memory backup expiry deferred for ${bot.id}: ${(error as Error).message}`);
        }
      }
    }
  };
  return { run, pending: batch.pending };
}

export function startMemoryUpgrade(bots: readonly Bot[], now: number, log: (line: string) => void) {
  const [first, second] = batches.map(batch => startBatch(batch, bots, now, log));
  return async (roster: readonly Bot[], time: number, eligible: (bot: Bot) => boolean, cancelled: () => boolean) => {
    await first.run(roster, time, eligible, cancelled);
    await second.run(roster, time, bot => !first.pending.has(bot.id) && eligible(bot), cancelled);
  };
}
