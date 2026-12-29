import { createHash } from "node:crypto";

import type { RuntimeEvent } from "../shared/runtime-events.ts";
import { screenSurfaceForTool, screenTouchingTool } from "../shared/tool-surface.ts";
export { screenSurfaceForTool, screenTouchingTool };

export function browserNavigationFailed(previous: boolean, name: string, ok: boolean): boolean {
  if (!/(?:^|_)browser_(?:open|navigate|reload|back|forward|tabs|batch)$/i.test(name)) return previous;
  return !ok || (previous && !/(?:open|navigate|reload|back|forward)$/i.test(name));
}

type BrowserStep = Pick<Extract<RuntimeEvent, { itemType: "tool"; ok: boolean }>, "ok" | "browserReading" | "browserDispatch" | "browserEmpty" | "browserTabAction">;

export class BrowserTurnFrames {
  constructor(currentDocument?: () => string | undefined) { this.#current = currentDocument; }
  readonly #current?: () => string | undefined;
  #document?: string;
  #stale = false;
  #empty = false;
  #delivered = false;

  completed(name: string, step: BrowserStep) {
    if (step.browserTabAction === "list" || /_tab_list$/i.test(name)) return;
    const tabChange = !!step.browserTabAction || /_tab_(?:new|switch|close)$/i.test(name);
    this.#stale = step.browserDispatch === "notOpened" || step.browserReading === "unknown" || (tabChange ? !step.ok : browserNavigationFailed(this.#stale, name, step.ok));
    if (step.ok && (tabChange || screenTouchingTool(name))) this.#document = this.#current?.();
    if (step.ok && (tabChange || /(?:^|_)browser_(?:open|navigate|reload|back|forward)$/i.test(name))) this.#empty = false;
    if (step.browserEmpty) this.#empty = true;
    if (step.ok && (tabChange || screenTouchingTool(name)) && !/screenshot$/i.test(name)) this.#delivered = false;
  }

  allowImage(image: { browserScreenshot?: true; browserScreenshotRequested?: true | "verified"; browserEmpty?: true }) {
    return !image.browserScreenshot || image.browserScreenshotRequested === "verified" ||
      (!this.#stale && (!!image.browserScreenshotRequested || !(this.#empty || image.browserEmpty)));
  }

  delivered() { this.#delivered = true; }
  skipFinal() { return this.#stale || this.#empty || this.#delivered || this.#document !== this.#current?.(); }
}

export function screenFrameHash(png: string): string {
  return createHash("sha256").update(png).digest("hex");
}

export function settledFrameIsNews(shownFrameHash: string | undefined, png: string): boolean {
  return shownFrameHash === undefined || screenFrameHash(png) !== shownFrameHash;
}

