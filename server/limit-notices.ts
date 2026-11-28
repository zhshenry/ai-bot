// What the person hears when an engine reaches its usage limit: once per bot for each stretch the engine is limited,
// never once per refused turn. A stretch ends when its reset time passes, or when the engine works again. When the
// engine named no reset, the stretch lasts UNNAMED_STRETCH_MS after its last refusal: longer than the hour the engine is
// then held, so the try after that hour, refused again, is the same stretch.
import { readFileSync } from "node:fs";

import { writeFileAtomic } from "./atomic.ts";
import { UNNAMED_LIMIT_MS } from "./limit-resets.ts";
import { hostTimeZone } from "./turn-clock.ts";

type Told = Record<string, number>;

/** How long a limit that named no reset counts as one stretch after its last refusal. */
export const UNNAMED_STRETCH_MS = 3 * UNNAMED_LIMIT_MS;

export interface LimitNoticeFacts {
  /** The limited engine's name, as the person knows it: "Codex". */
  engine: string;
  bot: string;
  /** When the limit resets, when the engine said. */
  resetsAt?: number;
  /** Claude's extra usage credits ran out: only that model is limited. */
  credits?: boolean;
}

function resetClock(at: number, timeZone = hostTimeZone()): string {
  try {
    const sameDay = new Date(at).toDateString() === new Date().toDateString();
    return new Date(at).toLocaleString("en-US", { ...(sameDay ? {} : { weekday: "short" }), hour: "numeric", minute: "2-digit", timeZone });
  } catch {
    return new Date(at).toISOString().slice(11, 16) + " UTC";
  }
}

export function limitNoticeText(facts: LimitNoticeFacts, timeZone?: string): string {
  const until = facts.resetsAt ? ` until ${resetClock(facts.resetsAt, timeZone)}` : "";
  const what = facts.credits ? `${facts.engine}'s extra usage credits are used up` : `${facts.engine} reached its limit${until}`;
  return facts.resetsAt && !facts.credits
    ? `${what}, so ${facts.bot} waits until then. You can choose another model in its settings.`
    : `${what}, so ${facts.bot} waits. You can choose another model in its settings.`;
}

export function signedOutNoticeText(facts: { engine: string; bot: string; where: string; stuck?: readonly string[] }): string {
  const stuck = facts.stuck ?? [];
  const shown = stuck.length > 3 ? `${stuck.slice(0, 3).join(", ")} and ${stuck.length - 3} more`
    : stuck.length > 1 ? `${stuck.slice(0, -1).join(", ")} and ${stuck.at(-1)}` : stuck[0];
  return `${facts.engine} is signed out ${facts.where}. Sign in again in Settings → AI to keep using it.${stuck.length ? ` Until then ${shown} can't run.` : ""}`;
}

export class LimitNotices {
  private readonly file: string;
  private readonly now: () => number;
  private told: Told;

  constructor(file: string, now: () => number = Date.now) {
    this.file = file;
    this.now = now;
    try {
      const raw = JSON.parse(readFileSync(file, "utf8")) as unknown;
      this.told = raw && typeof raw === "object" && !Array.isArray(raw)
        ? Object.fromEntries(Object.entries(raw as Record<string, unknown>).filter((entry): entry is [string, number] => Number.isFinite(entry[1])))
        : {};
    } catch {
      this.told = {};
    }
  }

  /** True the first time in this stretch of `engine`'s limit for `botId`; the stretch then lasts until `resetsAt`. */
  first(botId: string, engine: string, resetsAt?: number): boolean {
    const key = `${botId}\u0000${engine}`, now = this.now();
    const until = resetsAt && resetsAt > now ? resetsAt : now + UNNAMED_STRETCH_MS;
    const known = this.told[key];
    this.told = Object.fromEntries(Object.entries(this.told).filter(([, end]) => end > now));
    this.told[key] = Math.max(known && known > now ? known : 0, until);
    this.save();
    return !(known && known > now);
  }

  /** True when `everyMs` has passed since this was last said for `botId`, and then the clock restarts: a refusal in between
   * does not push the next telling back. A mark further out than `everyMs` was not left by this schedule, so it counts as told long ago. */
  due(botId: string, engine: string, everyMs: number): boolean {
    const key = `${botId}\u0000${engine}`, now = this.now();
    const next = this.told[key];
    if (next !== undefined && next > now && next - now <= everyMs) return false;
    this.told = Object.fromEntries(Object.entries(this.told).filter(([, end]) => end > now));
    this.told[key] = now + everyMs;
    this.save();
    return true;
  }

  /** The engine works again for this bot: its next limit is a new stretch. */
  ended(botId: string, engine: string): void {
    const key = `${botId}\u0000${engine}`;
    if (!(key in this.told)) return;
    delete this.told[key];
    this.save();
  }

  /** The engine works again for every bot (it is signed in again): each bot's next refusal is a new stretch. */
  endedEverywhere(engine: string): void {
    const kept = Object.fromEntries(Object.entries(this.told).filter(([key]) => !key.endsWith(`\u0000${engine}`)));
    if (Object.keys(kept).length === Object.keys(this.told).length) return;
    this.told = kept;
    this.save();
  }

  private save(): void {
    try { writeFileAtomic(this.file, JSON.stringify(this.told), { mode: 0o600 }); } catch {}
  }
}
