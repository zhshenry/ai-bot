export interface HoldLimits {
  readonly graceMs: number;
  readonly idleMs: number;
}

const IDLE_MS = { default: 5 * 60_000, min: 60_000, max: 60 * 60_000 };

/** AI_BOT_BROWSER_HOLD_IDLE_MS sets the idle reminder, from one minute to an hour; anything else keeps five minutes. */
export function holdLimits(env: NodeJS.ProcessEnv = process.env): HoldLimits {
  const idle = Number(env.AI_BOT_BROWSER_HOLD_IDLE_MS);
  return { graceMs: 2 * 60_000, idleMs: Number.isFinite(idle) && idle >= IDLE_MS.min && idle <= IDLE_MS.max ? idle : IDLE_MS.default };
}

export const HOLD_LIMITS: HoldLimits = holdLimits();

/** An open view retains control. Only losing the last view starts the release grace period. */
export class HoldClock {
  #reminding = false;
  readonly #changed: () => void;
  #idle: ReturnType<typeof setTimeout> | undefined;
  #grace: ReturnType<typeof setTimeout> | undefined;
  readonly #end: () => void;
  readonly #limits: HoldLimits;

  constructor(end: () => void, limits: HoldLimits | undefined, changed: () => void) {
    this.#changed = changed;
    this.#end = end;
    this.#limits = limits ?? HOLD_LIMITS;
  }

  get reminding(): boolean { return this.#reminding; }

  used(): void {
    clearTimeout(this.#idle);
    this.#idle = setTimeout(() => {
      this.#reminding = true;
      this.#changed();
    }, this.#limits.idleMs);
    this.#idle.unref?.();
    if (this.#reminding) {
      this.#reminding = false;
      this.#changed();
    }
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
    this.#reminding = false;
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
