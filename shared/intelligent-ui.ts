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

type CardRow = {
  role: string; kind: string; turnId?: string; from?: unknown; automation?: unknown;
  app?: { title?: unknown }; widget?: { root?: object };
};

/** Match only direct replies within one user turn. Older tool rows may lack a turn ID. */
export function distinctUiBlocks(blocks: UiAnswer["blocks"], turnId: string | undefined, tools: readonly CardRow[]) {
  if (!blocks?.length || !tools.length) return blocks;
  const kept = blocks.filter(block => block.kind !== "interactive" || typeof block.title !== "string" ||
    !tools.some(row => {
      if (row.role !== "bot" || row.from || row.automation || (row.turnId && turnId && row.turnId !== turnId)) return false;
      const root = row.widget?.root;
      const title = row.kind === "app" ? row.app?.title : row.kind === "widget" && root && "title" in root ? root.title : undefined;
      return typeof title === "string" && title.trim() && title.trim() === block.title.trim();
    }));
  if (kept.length === blocks.length) return blocks;
  return kept.some(b => b.kind === "interactive") ? kept : undefined;
}
