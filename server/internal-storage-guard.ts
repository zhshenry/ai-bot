import { homedir } from "node:os";
import { isAbsolute, resolve } from "node:path";
import { ApplicationPrivateFiles } from "./application-private-files.ts";
import { DATA_DIR } from "./config.ts";
import { PROGRESS_GUIDANCE, trackingWrite } from "./routine-progress.ts";
import type { ApprovalInstruction } from "./contracts.ts";
import { hostFileRefusal } from "./host-file-tools.ts";
import { shellCommandOfToolCall } from "./safety-floor-gate.ts";

const home = homedir();
const policy = new ApplicationPrivateFiles(home, [DATA_DIR]);

// Only literal targets visible to the host can be checked here. External CLI processes are not sandboxed by this check.
export async function delegatedStorageRefusal(text: string, cwd?: string): Promise<string | null> {
  if (!/memory|routines\.json/iu.test(text)) return null;
  const words = text.replaceAll("\\\\", "\\").match(/"[^"]+"|'[^']+'|[^\s"'\x60,;|&<>()={}]+/gu) ?? [];
  for (const word of words) {
    const target = word.replace(/^["']|["']$/gu, "").replace(/^~(?=[\\/])/u, () => home);
    if (!/(?:memory(?:\.md|[\\/]|-journal[\\/])|(?:account-memory|routines)\.json)/iu.test(target) || (!isAbsolute(target) && !cwd)) continue;
    const reason = await policy.internalRefusal(resolve(cwd ?? home, target));
    if (reason) return reason;
  }
  return null;
}

export async function toolStorageRefusal(shown: { kind?: string; operation?: string; input: Record<string, unknown> }, cwd?: string, context?: () => readonly ApprovalInstruction[], progressFiles?: readonly string[]) {
  if (shown.kind === "host-file" && progressFiles?.length) {
    const name = String(shown.input.path ?? "").split(/[\\/]/u).at(-1)?.toLowerCase();
    if (progressFiles.some(file => file.toLowerCase() === name)) return PROGRESS_GUIDANCE;
  }
  if (shown.kind === "host-file" && shown.operation === "write_file") {
    const history = context?.();
    const task = history?.find(row => row.source === "owner-routine");
    if (trackingWrite(shown.input, task?.text ?? history?.at(-1)?.text ?? "", !!task)) return PROGRESS_GUIDANCE;
  }
  if (shown.kind === "host-file") return hostFileRefusal(home, [DATA_DIR], shown.operation ?? "", shown.input);
  const line = shellCommandOfToolCall(shown.input);
  return line ? delegatedStorageRefusal(line, cwd) : null;
}
