import type { ImChannelId } from "../../shared/im-channels.ts";
import { hasAdapter, runAdapter } from "../connector-packages/adapter.ts";
import { activeConnector } from "../connector-packages/runtime.ts";
import { mappedCommand } from "./transport.ts";

type Quote = { msg_idx?: string; content?: string };

// The VM gets line separators and reference matches, never sender IDs, credentials, URLs or the message body.
export function receiveText(id: ImChannelId, source: string | string[], ref?: string, elements: Quote[] = []) {
  if (activeConnector(id) === null) return null;
  const text = typeof source === "string" ? source : source.join("\n");
  if (text.length > 12_000) return null;
  const candidates = ref ? elements.map((item, index) =>
    item.msg_idx === ref ? "matched" : !index && !item.msg_idx ? "implicit" : "other") : [];
  if (!hasAdapter(id)) {
    const quote = elements[candidates.findIndex(value => value !== "other")]?.content;
    return { text, quote };
  }
  const breaks = typeof source === "string" ? text.match(/[\r\n\u2028\u2029]+/g) ?? []
    : source.map(part => part.replace(/[^\r\n\u2028\u2029]+/g, "x")).join("|").match(/[|\r\n\u2028\u2029]+/g) ?? [];
  try {
    const output = runAdapter(id, "receive", { breaks, candidates });
    if (!output || typeof output !== "object" || !("lines" in output) || !Array.isArray(output.lines)
      || output.lines.length !== breaks.length || !("quote" in output) || typeof output.quote !== "number") return null;
    const { lines, quote } = output;
    if (lines.some((value, i) => !Number.isInteger(value) || value < 1 || value > breaks[i]!.length)) return null;
    if (!Number.isInteger(quote) || (quote === -1 ? candidates.some(value => value !== "other")
      : candidates[quote] !== "matched" && (candidates[quote] !== "implicit" || candidates.includes("matched")))) return null;
    let index = 0;
    const normalized = mappedCommand(text) ? text : text.replace(/[\r\n\u2028\u2029]+/g, () => "\n".repeat(lines[index++]));
    if (normalized !== text && mappedCommand(normalized)) return null;
    return { text: normalized, quote: elements[quote]?.content };
  } catch { return null; }
}

// The package chooses only split points. The host owns the content, maximum size and truncation notice.
export function replyParts(id: ImChannelId, text: string, limit: number, notice: string): string[] {
  if (activeConnector(id) === null) throw Error("Connector paused");
  const chars = Array.from(text);
  const capacity = id === "qq" ? limit : 36_000;
  const truncated = chars.length > capacity;
  const suffix = truncated ? Array.from(notice) : [];
  const payload = chars.slice(0, capacity - suffix.length);
  if (!hasAdapter(id)) {
    const all = payload.concat(suffix);
    return Array.from({ length: Math.ceil(all.length / limit) }, (_, i) => all.slice(i * limit, (i + 1) * limit).join(""));
  }
  const layout = payload.map(ch => ch === "\n" ? "\n" : /\s/u.test(ch) ? " " : /[。！？.!?]/u.test(ch) ? "!" : "x").join("");
  const cuts = runAdapter(id, "reply", { layout, limit, truncated });
  if (!Array.isArray(cuts) || !cuts.length || cuts.length > Math.ceil(payload.length / (limit / 2)) || (id === "qq" && cuts.length !== 1)) throw Error("Invalid message split");
  let start = 0;
  const parts = cuts.map((end, index) => {
    if (!Number.isSafeInteger(end) || end <= start || end > payload.length || end - start > limit
      || (index < cuts.length - 1 && end - start < limit / 2)) throw Error("Invalid message split");
    const chunk = payload.slice(start, end).join("");
    start = end;
    return chunk;
  });
  if (start !== payload.length && !(id === "qq" && truncated && start >= payload.length * 0.8)) throw Error("Incomplete message");
  if (truncated) {
    if (cuts.length > 1 && Array.from(parts.at(-1)!).length + suffix.length > limit) parts.push(notice);
    else parts[parts.length - 1] += notice;
  }
  return parts;
}
