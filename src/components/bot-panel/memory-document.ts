import type { MemoryDoc } from "@/lib/memory";

const stamp = /^(- (\d{4}-\d{2}-\d{2}) · (?:from ([^·\n]+) · )?)(.*)$/;
const marks = /(?: · (?:updated|confirmed|until|expired|superseded|moved) \d{4}-\d{2}-\d{2})+$/;

export function memoryDocument(doc: MemoryDoc) {
  const raw = doc.seed ? "" : doc.text;
  const prefix = raw.match(/^(?:\uFEFF)?(?:---\r?\n[\s\S]*?\r?\n(?:---|\.\.\.)(?:\r?\n|$))?/)![0];
  const rows: string[] = [];
  const records = new Map<number, { prefix: string; suffix: string; date: string; source?: string; until?: string }>();
  const hidden = new Map<number, string[]>();
  function hide(line: string) {
    if (!hidden.has(rows.length)) hidden.set(rows.length, []);
    hidden.get(rows.length)!.push(line);
  }
  let fence = "";
  let skipIndented = false;
  for (const line of raw.slice(prefix.length).split(/\r?\n/)) {
    if (skipIndented && /^[ \t]/.test(line)) { hide(line); continue; }
    skipIndented = false;
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker;
      else if (marker.startsWith(fence) && line.trim() === marker) fence = "";
    }
    const match = !fence && stamp.exec(line);
    if (!match) { rows.push(line); continue; }
    const [, head, date, source, body] = match;
    const suffix = body.match(marks)?.[0] ?? "";
    if (/ · (expired|superseded|moved) /.test(suffix)) {
      hide(line);
      skipIndented = true;
      continue;
    }
    records.set(rows.length, { prefix: head, suffix, date, source, until: suffix.match(/ · until (\S+)/)?.[1] });
    rows.push("- " + body.slice(0, body.length - suffix.length));
  }

  function restore(text: string) {
    const next = text.split("\n");
    const matches = new Map<string, number[]>();
    rows.forEach((line, i) => {
      if (!matches.has(line)) matches.set(line, []);
      matches.get(line)!.push(i);
    });
    const origins = next.map(line => matches.get(line)?.shift());
    const used = new Set(origins);
    const changed = rows.flatMap((line, i) => !used.has(i) && line.startsWith("- ") ? [i] : []);
    const edits = next.flatMap((line, i) => origins[i] === undefined && line.startsWith("- ") ? [i] : []);
    for (const [position, i] of edits.entries()) {
      if (changed.length === edits.length) origins[i] = changed[position];
      else if (!used.has(i) && records.has(i)) origins[i] = i;
    }

    const pending = new Map(hidden);
    const lines: string[] = [];
    for (const [i, line] of next.entries()) {
      const origin = origins[i] ?? i;
      if (pending.has(origin)) {
        lines.push(...pending.get(origin)!);
        pending.delete(origin);
      }
      const record = origins[i] === undefined ? undefined : records.get(origin);
      lines.push(record ? record.prefix + line.slice(2) + record.suffix : line);
    }
    for (const group of pending.values()) lines.push(...group);
    return prefix + lines.join(raw.includes("\r\n") ? "\r\n" : "\n");
  }
  return { text: rows.join("\n"), records, restore };
}
