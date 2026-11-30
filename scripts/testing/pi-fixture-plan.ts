import { appendFileSync, existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { ownTurnText } from "../../server/testing/room-handoff-agent.ts";

export type PiPlan = {
  steps?: Array<{ tool?: string; arguments: Record<string, unknown> }>;
  writeFiles?: Record<string, string>;
  reply?: string;
  error?: string;
  readyFile?: string;
  gateFile?: string;
};
type ScriptEntry = PiPlan & { key: string; match: string[]; repeat?: boolean };
type BotPlan = PiPlan & {
  turns?: PiPlan[];
  script?: ScriptEntry[];
  byPrompt?: Array<{ promptIncludes: string; plan: BotPlan }>;
};
const rows = (file: string): Array<Record<string, any>> => existsSync(file)
  ? readFileSync(file, "utf8").trim().split("\n").filter(Boolean).map(line => JSON.parse(line)) : [];

export function selectPiPlan(dataDir: string, botId: string, system: string, index: number, fallback?: PiPlan): PiPlan {
  const path = join(dataDir, "room-plan.json");
  const plans = existsSync(path) ? JSON.parse(readFileSync(path, "utf8")) as Record<string, BotPlan> : {};
  const bot = plans[botId];
  if (!bot) return fallback ?? {};
  const turn = rows(join(dataDir, "pi-prompts.jsonl")).findLast(row => row.botId === botId && row.systemPrompt === system);
  if (!turn) throw new Error("Scripted Pi response has no matching SDK turn trace");
  const context = system + "\n" + JSON.stringify(turn.prompt);
  const base = bot.byPrompt?.find(rule => context.includes(rule.promptIncludes))?.plan ?? bot;
  const previous = rows(path + ".evidence.jsonl").filter(row => row.botId === botId);
  const used = new Set(previous.map(row => row.planKey));
  const own = ownTurnText(turn.prompt);
  const matches = (entry: ScriptEntry) => entry.match.every(text => own.includes(text));
  const entry = bot.script && (bot.script.find(entry => !entry.repeat && !used.has(entry.key) && matches(entry)) ?? bot.script.find(entry => entry.repeat && matches(entry)));
  appendFileSync(path + ".evidence.jsonl", JSON.stringify({ ...turn, system: turn.systemPrompt, turnIndex: index,
    ...(entry ? { planKey: entry.key } : {}), ...(bot.script && !entry ? { unplanned: true } : {}) }) + "\n");
  if (bot.script && !entry) throw new Error(`Unplanned fixture Pi turn for ${botId}: ${own.slice(0, 300)}`);
  return entry ?? base.turns?.[index] ?? base;
}
