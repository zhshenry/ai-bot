/** Untrusted JavaScript source for an isolated runtime. Never evaluate it in the host. */
export type UiProgram = {
  version: 1;
  source: string;
  slots: number;
  /** An optional, display-only chart was omitted. The remaining controls must still have a result. */
  omittedChart?: true;
  binding?: { ref: string; revision: string; sourceMessageId?: string };
};

/** Only capable clients read ordered blocks. All text-only consumers use text as-is. */
export type UiAnswer = {
  text: string;
  blocks?: (
    | { kind: "markdown"; text: string }
    | { kind: "interactive"; blockId: string; title: string; program?: UiProgram; issue?: string; pending?: true; retry?: { revision?: string } }
  )[];
};
