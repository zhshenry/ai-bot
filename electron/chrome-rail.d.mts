export declare const CHROME_RAIL_WIDTH: number;
export declare const CHROME_RAIL_PATH: string;
export declare const RAIL_OFFER_GRACE_MS: number;
/** What the page beside the window's rail knows of it: whether this window has one (two places or more) and whether the
 * person hid it. Never the places on it. */
export interface ChromeRailState { available: boolean; hidden: boolean }

export interface ChromeRailBridge {
  state?(): Promise<ChromeRailState>;
  drawsFrame?(drawn?: boolean): Promise<void>;
  /** From the person's click. */
  setHidden?(hidden: boolean): Promise<ChromeRailState>;
  onState?(callback: (state: ChromeRailState) => void): () => void;
  expand?(on: boolean): Promise<void>;
  onSkin?(callback: (skin: string) => void): () => void;
  /** From the person's click on a page beside the rail: This computer opens, with Settings on that page when one is named. */
  openComputer?(page?: string): Promise<void>;
  /** Whether the page beside the rail draws the window's frame, as main hears it. */
  onFramed?(callback: (framed: boolean) => void): () => void;
}
export interface ChromeRail {
  attach(window: unknown): void;
  refresh(): void;
  holdOpen(on: boolean): void;
  expand(on: boolean): void;
  owns(event: unknown): boolean;
  shown(): boolean;
  framed(): boolean;
  expanded(): boolean;
  send(channel: string, ...values: unknown[]): void;
  install(ipcMain: { handle(channel: string, handler: (...args: any[]) => unknown): void }): void;
}
export declare function createChromeRail(deps: {
  createView: (options: object) => any;
  preload: string;
  args: () => string[];
  url: () => string;
  wanted: () => boolean;
  prefs?: () => { railHidden(): boolean; setRailHidden(hidden: boolean): void; windowFrame?(): boolean } | null;
  changed?: () => void;
  log?: (line: string) => void;
}): ChromeRail;
