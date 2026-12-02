import { createHash } from "node:crypto";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { writeFileAtomic } from "./atomic.ts";
import { commandReceipt } from "./commands.ts";
import { redactSecretsInText } from "./redact.ts";
import type { Message, Store } from "./store.ts";

/** Writes a hook's tool result, cut at `max` characters, to a private file; true when it fit whole. */
export function spillToolResult(dir: string, key: string, text: string, max: number): boolean {
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  const bounded = text.length > max ? `${text.slice(0, max)}\n[… ${text.length - max} more characters omitted]` : text;
  writeFileAtomic(join(dir, `${createHash("sha256").update(key).digest("hex")}.txt`), bounded, { mode: 0o600 });
  return text.length <= max;
}

export function saveHookToolResult(store: Pick<Store, "patchMessage">, root: string, threadId: string, row: Message, text: string): void {
  if (!row.turnId || !row.tool?.itemId) return;
  const command = { kind: "hook.ingest", key: `${threadId}:${row.turnId}:${row.tool.itemId}` };
  if (commandReceipt(command.kind, command.key)) return;
  const dir = join(root, threadId.replace(/[^\w.-]/g, "_"));
  const fullResult = spillToolResult(dir, command.key, redactSecretsInText(text), 512 * 1024);
  store.patchMessage(threadId, row.id, { tool: { ...row.tool, fullResult } }, command);
}
