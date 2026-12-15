import { posix, win32 } from "node:path";

export function internalMemoryComputerRefusal(target: string | null, roots: readonly string[]): string | null {
  if (!target || target.includes("\0")) return null;
  for (const root of roots) {
    const paths = win32.isAbsolute(root) ? win32 : posix;
    if (!paths.isAbsolute(target)) continue;
    const relative = paths.relative(root, target).split(paths.sep).join("/");
    const name = paths === win32 ? relative.toLowerCase() : relative;
    if (name !== (paths === win32 ? "memory.md" : "MEMORY.md") && name !== "memory" && !name.startsWith("memory/")) continue;
    return "This is internal Bot memory. No computer action was performed or computer permission requested. Use session_search scope=memory with memory_file from your current topic directory; do not use computer file or screen tools for these notes. If internal reading is unavailable, explain that instead of requesting computer access.";
  }
  return null;
}
