// Read before main.tsx's first-paint writes: applySkin stamps aibot-skin on every boot.
const PRIOR_RUN_KEYS = ["aibot-skin", "aibot-installed", "aibot-email-gate", "aibot-drafts", "aibot-show-threads"];

export function hasPriorRun(store: Pick<Storage, "getItem"> | undefined): boolean {
  try {
    return PRIOR_RUN_KEYS.some((key) => store?.getItem(key) != null);
  } catch {
    return false;
  }
}
