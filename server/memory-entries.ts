// MEMORY.md entry grammar: `- YYYY-MM-DD · from <source> · text[ · until YYYY-MM-DD]`, struck through when superseded.

export const UNTIL_DATE = /^\d{4}-\d{2}-\d{2}$/;
const DATED = /^(- (\d{4}-\d{2}-\d{2}) · (?:from [^·\n]* · )?)(.*)$/;
const UNTIL_MARK = / · until (\d{4}-\d{2}-\d{2})(?= · |$)/;
const TRAILING_MARKS = /(?: · (?:updated|confirmed|until|expired|superseded|moved) \d{4}-\d{2}-\d{2})+$/;
const BULLET = /^\s*(?:[-*•]|\d+[.)])\s+/;
/** A safety or health fact always loads: neither organize nor the size rule moves one out of MEMORY.md. */
const ALWAYS_CORE = /\b(?:allerg\w*|anaphyla\w*|intoleran\w*|vegetarian|vegan|halal|kosher|gluten|lactose|diet\w*|diabet\w*|asthma\w*|epilep\w*|pregnan\w*|medicat\w*|medicine|medical|disabilit\w*|wheelchair|blind|deaf|health)\b/i;

export function alwaysCore(body: string): boolean {
  return ALWAYS_CORE.test(body);
}

export interface MemoryEntryLine {
  line: number;
  end: number;
  raw: string;
  prefix: string;
  body: string;
  date: string;
  until: string | null;
  struck: boolean;
}

export function isMemoryDate(value: unknown): value is string {
  if (typeof value !== "string" || !UNTIL_DATE.test(value)) return false;
  const parsed = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(parsed.getTime()) && parsed.toISOString().slice(0, 10) === value;
}

export function untilMark(until: string | undefined): string {
  return until ? ` · until ${until}` : "";
}

const togglesFence = (line: string) => (line.match(/```/g)?.length ?? 0) % 2 === 1;

/** Undated hand-written lines are not entries and upkeep never touches them. */
export function parseMemoryEntries(text: string): MemoryEntryLine[] {
  const out: MemoryEntryLine[] = [];
  const lines = text.split("\n").map((line) => line.replace(/\r$/, ""));
  for (let line = 0; line < lines.length;) {
    const raw = lines[line];
    const m = DATED.exec(raw);
    if (!m) {
      line += 1;
      continue;
    }
    let open = togglesFence(raw);
    let end = line + 1;
    for (let next = line + 1; next < lines.length && !DATED.test(lines[next]); next += 1) {
      if (!open && !/^[ \t]/.test(lines[next]) && !lines[next].startsWith("```")) break;
      if (togglesFence(lines[next])) open = !open;
      if (!open) end = next + 1;
    }
    const rest = m[3];
    const struck = rest.startsWith("~~");
    const until = UNTIL_MARK.exec(rest)?.[1] ?? null;
    const body = rest.replace(TRAILING_MARKS, "").replace(/^~~/, "").replace(/~~$/, "").trim();
    out.push({ line, end, raw, prefix: m[1], body, date: m[2], until, struck });
    line = end;
  }
  return out;
}

export function memoryContextText(text: string): string {
  let frontmatter = /^(?:\uFEFF)?---\r?\n/.test(text);
  let fence: string | undefined;
  return text.split("\n").map((line, index) => {
    if (frontmatter) {
      if (index > 0 && /^(?:---|\.\.\.)\r?$/.test(line)) frontmatter = false;
      return line;
    }
    const marker = /^ {0,3}(`{3,}|~{3,})/.exec(line);
    if (marker) {
      if (!fence) fence = marker[1];
      else if (marker[1][0] === fence[0] && marker[1].length >= fence.length && !line.slice(marker[0].length).trim()) fence = undefined;
      return line;
    }
    if (fence) return line;
    const match = DATED.exec(line.replace(/\r$/, ""));
    if (!match || !/ · from \S/.test(match[1]) || !isMemoryDate(match[2])) return line;
    return "- [recorded " + match[2] + "] " + line.slice(match[1].length);
  }).join("\n");
}

export function memoryContextSnippet(text: string, snippet: string): string {
  const compact = memoryContextText(text).split("\n");
  const lines: string[] = [];
  const edits: Array<{ start: number; end: number; text: string }> = [];
  let offset = 0;
  for (const [index, raw] of text.split("\n").entries()) {
    const line = raw.replace(/\s+/g, " ").trim();
    if (!line) continue;
    lines.push(line);
    if (compact[index] !== raw) {
      const match = DATED.exec(raw.replace(/\r$/, ""))!;
      const prefix = match[1].replace(/\s+/g, " ").trimEnd();
      edits.push({ start: offset, end: offset + prefix.length, text: "- [recorded " + match[2] + "]" });
    }
    offset += line.length + 1;
  }
  if (!edits.length) return snippet;
  let shown = snippet.replace(/^…\s*|\s*…$/g, "").trim();
  const full = lines.join(" ");
  const start = full.indexOf(shown), end = start + shown.length;
  if (!shown || start < 0 || full.indexOf(shown, start + 1) >= 0) return snippet;
  for (const edit of edits.reverse()) {
    if (edit.start >= start && edit.end <= end) {
      shown = shown.slice(0, edit.start - start) + edit.text + shown.slice(edit.end - start);
    }
  }
  return (snippet.startsWith("…") ? "…" : "") + shown + (snippet.endsWith("…") ? "…" : "");
}

export function isExpired(entry: Pick<MemoryEntryLine, "until" | "struck">, today: string): boolean {
  return !entry.struck && entry.until !== null && entry.until < today;
}

export function withoutExpired(text: string, today: string): { text: string; hidden: number } {
  const expired = parseMemoryEntries(text).filter((e) => isExpired(e, today));
  if (!expired.length) return { text, hidden: 0 };
  const dropped = new Set<number>();
  for (const entry of expired) for (let line = entry.line; line < entry.end; line++) dropped.add(line);
  return { text: text.split("\n").filter((_, index) => !dropped.has(index)).join("\n"), hidden: expired.length };
}

/** Deliberately narrow: `-10` and `10`, `C++` and `C`, `API_KEY` and `api_key` stay different facts. */
export function factIdentity(text: string): string {
  return text
    .normalize("NFC")
    .replace(BULLET, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\.$/, "")
    .trim();
}

export function lineFactIdentity(line: string): string {
  const entry = parseMemoryEntries(line)[0];
  if (entry) return entry.struck ? "" : factIdentity(entry.body);
  return factIdentity(line.replace(/~~/g, ""));
}

export function notebookIdentities(text: string): Set<string> {
  return new Set(text.split("\n").map(lineFactIdentity).filter(Boolean));
}

export function withoutSuperseded(text: string): string {
  const dropped = new Set<number>();
  for (const entry of parseMemoryEntries(text)) {
    if (entry.struck) for (let line = entry.line; line < entry.end; line++) dropped.add(line);
  }
  return text.split("\n").filter((_, index) => !dropped.has(index)).join("\n");
}

/** Case, width, curly quotes and spacing aside, so a passage matches however the note was typed. */
export function foldForMatch(text: string): string {
  return text.normalize("NFKC").toLowerCase().replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, "\"").replace(/\s+/g, " ").trim();
}

/** Whether a note mentions `passage` as whole words ("IST" is not in "dentist"); null for a passage too short to name anything. */
export function passageMatcher(passage: string): ((text: string) => boolean) | null {
  const folded = foldForMatch(passage);
  if ((folded.match(/[\p{L}\p{N}]/gu)?.length ?? 0) < 3) return null;
  const pattern = new RegExp(`(?<![\\p{L}\\p{N}])${folded.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?![\\p{L}\\p{N}])`, "u");
  return (text) => pattern.test(foldForMatch(text));
}
