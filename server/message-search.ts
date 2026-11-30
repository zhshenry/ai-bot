import { cjkTokenParts, ftsPhrase, hasCjk } from "./cjk-search.ts";
const STOP_WORDS = new Set(
  "a an and are as at be by did do for from had has have how i in is it its of on or that the this to was we were what when where which who why with you your".split(" "),
);

/** Quote every token so FTS5 searches `AND`, `NOT`, `*`, `:` literally instead of parsing them. */
export function ftsQuery(query: string, mode: SearchMode = "all"): string | null {
  const tokens = query
    .split(/\s+/)
    .map((token) => token.replace(/"/g, "").trim())
    .filter(Boolean);
  if (!tokens.length) return null;
  const content = tokens.filter((token) => !STOP_WORDS.has(token.toLowerCase()));
  if (mode === "any") {
    const terms = recallTerms(query).map(recallMatchTerm).filter(Boolean);
    return terms.length ? terms.join(" OR ") : null;
  }
  return (content.length ? content : tokens).map(ftsPhrase).join(" ");
}

/** FTS5's unicode61 tokenizer cannot tell "-10" from "10" or "c++" from "c", even quoted, so punctuation terms are skipped. */
export function recallMatchTerm(term: string): string | null {
  if (!/^[\p{L}\p{N}]+$/u.test(term)) return null;
  if (hasCjk(term)) return ftsPhrase(term);
  if (!/^\p{L}{4,}$/u.test(term)) return `"${term}"`;
  const stem = term.length > 4 && term.endsWith("s") && !term.endsWith("ss") ? term.slice(0, -1) : term;
  return `"${stem}"*`;
}

export type SearchMode = "all" | "any";

const RECALL_FILLER = new Set(
  "about again also any anything can could does don't know me my please remember remind should tell there they us would hi hello hey thanks thank ok okay yes yeah no i'm im i've i'll i'd you're quick just".split(" "),
);

const trimToken = (raw: string) => raw.replace(/"/g, "").replace(/^[\s.,;:!?()[\]{}'`“”‘’]+|[\s.,;:!?()[\]{}'`“”‘’]+$/g, "").toLowerCase();

/** Words first, then the CJK bigrams, each list capped on its own so a long Chinese message cannot crowd out the words. */
export function recallTerms(query: string): string[] {
  const out: string[] = [];
  const bigrams: string[] = [];
  for (const raw of query.split(/[\s、。！？；：，（）【】《》〈〉「」『』]+|(?<=\p{L})[/,;:.—–-]+(?=\p{L})/u)) {
    const parts = hasCjk(raw) ? cjkTokenParts(raw.toLowerCase()) : { other: [raw], bigrams: [] };
    for (const pair of parts.bigrams) if (!bigrams.includes(pair)) bigrams.push(pair);
    for (const token of parts.other.map(trimToken)) {
      if (token.length < 2 && !/\d/.test(token)) continue;
      if (!/[\p{L}\p{N}]/u.test(token)) continue;
      if (STOP_WORDS.has(token) || RECALL_FILLER.has(token)) continue;
      if (!out.includes(token)) out.push(token);
    }
  }
  return [...out.slice(0, 16), ...bigrams.slice(0, 24)];
}
