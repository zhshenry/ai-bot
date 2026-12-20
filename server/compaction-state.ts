import { SUMMARY_FIELDS as FIELDS } from "../shared/compaction.ts";
import type { SummaryEntry } from "./compaction-summary.ts";

type Fact = { text: string; sources: string[] };
export type State = Record<typeof FIELDS[number], Fact[]>;

export function stateSources(state: State): string[] {
  return [...new Set(FIELDS.flatMap(field => state[field].flatMap(fact => fact.sources)))];
}

function priorIds(text: string) {
  const ids: string[] = [];
  for (const match of text.matchAll(/"sources"\s*:\s*(\[[^\]\n]*\])/g)) {
    try {
      const list: unknown = JSON.parse(match[1]!);
      if (Array.isArray(list)) ids.push(...list.filter(id => typeof id === "string"));
    } catch { /* A previous state can end mid-fragment. */ }
  }
  for (const match of text.matchAll(/^\[([^\]\s]+)\] |\bcited ([\w.-]+)/gm)) ids.push((match[1] ?? match[2])!);
  return ids;
}

export function stateReader(entries: SummaryEntry[], sources: ReadonlyMap<string, SummaryEntry>, limit: number, merging: boolean, intermediate: boolean) {
  const allowed = new Set<string>();
  for (const entry of entries) {
    if (merging) {
      for (const id of stateSources(JSON.parse(entry.text))) allowed.add(id);
    } else {
      allowed.add(entry.id);
      if (sources.get(entry.id)?.priorSummary || entry.origin === "summary") {
        for (const id of priorIds(entry.text)) if (sources.has(id)) allowed.add(id);
      }
    }
  }
  return (text: string): State => {
    const raw = text.trim().replace(/^```(?:json)?\s*\n([\s\S]*?)\n```$/, "$1");
    if (Buffer.byteLength(raw) > limit) throw new Error("invalid");
    const parsed = JSON.parse(raw);
    const state = {} as State;
    for (const field of FIELDS) {
      const facts = parsed?.[field];
      if (!Array.isArray(facts)) throw new Error("invalid");
      state[field] = [];
      for (const fact of facts) {
        if (typeof fact?.text !== "string" || !fact.text.trim() || !Array.isArray(fact.sources) || !fact.sources.length ||
          !fact.sources.every((id: unknown) => typeof id === "string" && allowed.has(id))) throw new Error("invalid");
        state[field].push({ text: fact.text, sources: [...new Set<string>(fact.sources)] });
      }
    }
    if (!stateSources(state).length && (!intermediate || merging || entries.some(entry => entry.role === "user" && !entry.origin && !entry.part))) throw new Error("invalid");
    state.completed = state.completed.filter(fact => {
      const tools = fact.sources.filter(id => sources.get(id)?.tool);
      if (!tools.length || tools.some(id => sources.get(id)!.tool!.ok === true)) return true;
      for (const id of tools) {
        const tool = sources.get(id)!.tool!;
        const text = "tool " + tool.name + (tool.ok === false ? ": failed" : ": unknown outcome");
        if (!state.evidence.some(item => item.text === text && item.sources.includes(id))) state.evidence.push({ text, sources: [id] });
      }
      return false;
    });
    return state;
  };
}
