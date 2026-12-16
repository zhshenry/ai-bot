import { DEFAULT_SECTION, releaseFromMarkdown, releaseLineText, type ReleaseSection } from "../../shared/release-notes.ts";

/** The GitHub update provider gives release notes as HTML; a generic feed often gives Markdown. Either way, as Markdown. */
export function notesAsMarkdown(notes: string): string {
  return notes
    .replace(/\r\n?/g, "\n")
    .replace(/<\s*(strong|b)\s*>/gi, "**")
    .replace(/<\s*\/\s*(strong|b)\s*>/gi, "**")
    .replace(/<\s*li[^>]*>/gi, "\n- ")
    .replace(/<\s*\/\s*(li|p|h[1-6]|ul|ol)\s*>|<\s*br\s*\/?>/gi, "\n")
    .replace(/<\s*h([1-6])[^>]*>/gi, (_, level: string) => `\n${"#".repeat(Number(level))} `)
    .replace(/<\s*\/?\s*code\s*>/gi, "`")
    .replace(/<[^>]+>/g, "")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&amp;/g, "&");
}

export function updateSections(notes?: string) {
  const markdown = notesAsMarkdown(notes ?? "").split(/^##\s+安装与数据\s*$/m)[0]!;
  const parse = (body: string) => releaseFromMarkdown(body, { version: "", date: "" }).sections;
  const [priority, ...more] = markdown.split(/^##\s+更多更新\s*$/m);
  const sections = parse(markdown);
  const merge = (groups: ReleaseSection[]) => {
    const merged = new Map<string, string[]>();
    for (const { title, items } of groups) {
      const key = title === DEFAULT_SECTION ? "" : title;
      merged.set(key, [...(merged.get(key) ?? []), ...items.map(releaseLineText)]);
    }
    return [...merged].map(([title, items]) => ({ title, items }));
  };
  const all = merge(sections);
  if (more.length) return { summary: merge(parse(priority!)), all };
  const legacy = releaseHighlights(notes);
  if (all.length === 1 && !all[0]!.title && legacy.length) return { summary: [{ title: "", items: legacy }], all };
  return { summary: all, all };
}

export function releaseHighlights(notes: string | undefined, max = 4): string[] {
  if (!notes?.trim()) return [];
  const markdown = notesAsMarkdown(notes);
  const out: string[] = [];
  for (const raw of markdown.split("\n")) {
    const item = /^\s*[-*+]\s+(.*)$/.exec(raw)?.[1]?.trim();
    if (!item) continue;
    const lead = /^\*\*(.+?)\*\*/.exec(item)?.[1]?.trim();
    if (lead?.endsWith(":") && item.replace(/^\*\*.+?\*\*/, "").trim() === "") continue;
    let line = lead ?? (/^(.+?[.!?])(\s|$)/.exec(item)?.[1] ?? item);
    line = line
      .replace(/\[([^\]]+)\]\([^)]*\)/g, "$1")
      .replace(/\s+by @[\w-]+ in \S+$/i, "")
      .replace(/\s*\((?:#\d+(?:,\s*)?)+\)/g, "")
      .replace(/https?:\/\/\S+/g, "")
      .replace(/[*_`~]+/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (line.length < 3) continue;
    if (line.length > 110) line = `${line.slice(0, 107).trimEnd()}…`;
    if (!out.includes(line)) out.push(line);
    if (out.length >= max) break;
  }
  return out;
}
