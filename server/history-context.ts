import { prefixBytes } from "./context-rebuild.ts";

interface HistoryLine { id: string; at: number; role: string; kind: string; text?: string; from?: { name?: string } }

/** Adjacent original messages from an already-authorized active path; inactive branches get no surrounding lines. */
export function historyContext(path: readonly HistoryLine[], messageId: string) {
  const messages = path.filter((line) => line.kind === "text" && line.text?.trim() && (line.role === "user" || line.role === "bot"));
  const at = messages.findIndex((line) => line.id === messageId);
  if (at < 0) return [];
  return messages.slice(Math.max(0, at - 1), at + 3).filter((line) => line.id !== messageId).map((line) => ({
    messageId: line.id, at: line.at, role: line.role, ...(line.from?.name ? { from: line.from.name } : {}),
    text: prefixBytes(line.text!, 1_200), truncated: Buffer.byteLength(line.text!) > 1_200,
  }));
}
