import { LATEST_USER_BASIS, SUMMARY_FIELDS, SUMMARY_HEADER } from "../../shared/compaction";
import { EXCERPT_SUMMARY_HEADER } from "../../shared/wire";
import { t } from "./i18n";

type Field = typeof SUMMARY_FIELDS[number];
type Fact = { text: string; basis?: string };
type State = Record<Field, Fact[]>;

function readState(raw: string): State | undefined {
  try {
    const state = JSON.parse(raw);
    if (SUMMARY_FIELDS.every(key => Array.isArray(state?.[key]) &&
      state[key].every((item: Fact) => typeof item?.text === "string" && item.text.trim() &&
        (item.basis === undefined || typeof item.basis === "string"))) &&
      SUMMARY_FIELDS.some(key => state[key].length)) return state;
  } catch { return; }
}

function toolStatus(name: string, outcome: string) {
  return t(outcome === "failed" ? "chat.compaction.toolFailed" : outcome === "reported success" ?
    "chat.compaction.toolOk" : "chat.compaction.toolUnknown", { name });
}

function readExcerpts(raw: string) {
  const lines: string[] = [];
  let partial = false;
  for (const line of raw.split("\n")) {
    if (!line.trim() || line === EXCERPT_SUMMARY_HEADER) continue;
    const match = /^\[[^\]]+\] (User message|Assistant\/record|Tool observation \((.+): (failed|reported success|unknown outcome)\)|\w+ data, not user authorization): (.*)$/.exec(line);
    if (!match) {
      if (/^(User message|Assistant\/record): /.test(line)) lines.push(line);
      else partial = true;
      continue;
    }
    if (match[3]) {
      lines.push(toolStatus(match[2]!, match[3]));
      continue;
    }
    try {
      const text: unknown = JSON.parse(match[4]!);
      if (typeof text !== "string" || text.startsWith(SUMMARY_HEADER)) { partial = true; continue; }
      const who = t(match[1] === "User message" ? "chat.you" : match[1] === "Assistant/record" ? "chat.assistant" : "chat.compaction.other");
      lines.push(who + " · " + text);
    } catch { partial = true; }
  }
  if (partial && lines.length) lines.push(t("chat.compaction.partial"));
  return lines;
}

function readableFact(fact: Fact, field: Field): string {
  const status = /^tool (.+): (failed|unknown outcome)$/.exec(fact.text);
  if (status && fact.basis?.includes(fact.text)) return toolStatus(status[1]!, status[2]!);
  if (field === "completed" && fact.basis?.includes("assistant claim") && !fact.basis.includes(": reported success")) {
    return t("chat.compaction.reported") + " · " + fact.text;
  }
  return fact.text;
}

export function compactionView(value: string) {
  const raw = value.trim().replaceAll("\r\n", "\n");
  const excerptOnly = raw.startsWith(EXCERPT_SUMMARY_HEADER);
  const structured = raw.startsWith(SUMMARY_HEADER) || /^\{\s*"(goals|constraints|completed|pending|decisions|evidence)"\s*:/.test(raw);
  const cut = raw.indexOf(EXCERPT_SUMMARY_HEADER);
  const state = structured ? readState((cut < 0 ? raw : raw.slice(0, cut)).replace(SUMMARY_HEADER, "").trim()) : undefined;
  const excerpts = cut < 0 ? [] : readExcerpts(raw.slice(cut));
  const legacy = !structured && !excerptOnly ? raw : "";
  const goals = state?.goals.map(goal => goal.text) ?? [];
  const latest = state?.goals[0]?.basis === LATEST_USER_BASIS;
  const fallback = !state && !legacy;
  const title = latest ? t("chat.compaction.latest") : goals[0] && goals[0].length <= 42 && !goals[0].includes("\n") ?
    goals.shift()! : t(fallback && excerpts.length ? "chat.compaction.excerpt" : "chat.compaction.title");
  const intro = latest ? goals.splice(0, 1) : goals;
  const rows: { label: string; items: string[] }[] = [];
  if (latest && goals.length) rows.push({ label: t("chat.compaction.older"), items: goals });
  for (const key of ["completed", "constraints", "decisions", "pending"] as const) {
    if (state?.[key].length) rows.push({ label: t(`chat.compaction.${key}`), items: state[key].map(item => readableFact(item, key)) });
  }
  const evidence = state?.evidence.map(item => readableFact(item, "evidence")) ?? [];
  if (fallback) intro.push(...(excerpts.length ? excerpts : [t("chat.compaction.unavailable")]));
  const copy = [title, ...intro, legacy, ...rows.flatMap(row => [row.label, ...row.items]),
    ...(evidence.length ? [t("chat.compaction.evidence"), ...evidence] : [])].filter(Boolean).join("\n");
  return { title, intro, rows, evidence, legacy, sources: state ? excerpts : [], copy, fallback };
}
