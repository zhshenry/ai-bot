// How long a person's hold on a bot's browser lasts without a hand-back, the same on both engines. The hold is the
// person's, not one view's: any of their views may hand it back or take it over, and their next view carries on with
// it when the one they used went. It ends `graceMs` after the last of their views went (a dropped stream or a phone in
// the background gets that long to come back), and `idleMs` after they last took control or sent input, kept or not,
// so a held browser never outlives the person. Every key they type starts the idle time again: the bots stay paused
// while they really type.
export interface HoldLimits {
  readonly graceMs: number;
  readonly idleMs: number;
}

const IDLE_MS = { default: 5 * 60_000, min: 60_000, max: 60 * 60_000 };

/** AI_BOT_BROWSER_HOLD_IDLE_MS sets the idle limit, from one minute to an hour; anything else keeps five minutes. */
export function holdLimits(env: NodeJS.ProcessEnv = process.env): HoldLimits {
  const idle = Number(env.AI_BOT_BROWSER_HOLD_IDLE_MS);
  return { graceMs: 2 * 60_000, idleMs: Number.isFinite(idle) && idle >= IDLE_MS.min && idle <= IDLE_MS.max ? idle : IDLE_MS.default };
}

export const HOLD_LIMITS: HoldLimits = holdLimits();

/** One browser's two hold timers. `end` runs when either passes, and checks that the hold is still the one timed. */
export class HoldClock {
  #warning: ReturnType<typeof setTimeout> | undefined;
  #warn: (() => void) | undefined;
  #idle: ReturnType<typeof setTimeout> | undefined;
  #grace: ReturnType<typeof setTimeout> | undefined;
  readonly #end: () => void;
  readonly #limits: HoldLimits;

  constructor(end: () => void, limits: HoldLimits = HOLD_LIMITS, warn?: () => void) {
    this.#warn = warn;
    this.#end = end;
    this.#limits = limits;
  }

  /** The person took control or sent input. */
  used(): void {
    clearTimeout(this.#idle);
    clearTimeout(this.#warning);
    if (this.#warn && this.#limits.idleMs > 15_000) {
      this.#warning = setTimeout(this.#warn, this.#limits.idleMs - 15_000);
      this.#warning.unref?.();
    }
    this.#idle = this.#after(this.#limits.idleMs);
  }

  /** Whether one of the person's views of the browser is open; with none, the grace runs. */
  watched(open: boolean): void {
    if (open) {
      clearTimeout(this.#grace);
      this.#grace = undefined;
    } else {
      this.#grace ??= this.#after(this.#limits.graceMs);
    }
  }

  stop(): void {
    clearTimeout(this.#warning);
    clearTimeout(this.#idle);
    clearTimeout(this.#grace);
    this.#idle = undefined;
    this.#grace = undefined;
  }

  #after(ms: number): ReturnType<typeof setTimeout> {
    const timer = setTimeout(() => {
      this.stop();
      this.#end();
    }, ms);
    timer.unref?.();
    return timer;
  }
}
