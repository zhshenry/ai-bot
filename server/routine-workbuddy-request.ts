import type { RoutineRequestDefinition } from "../shared/routine-request.ts";
import type { Routine } from "./routines.ts";
import { RoutineRequestError, type ParsedRoutineProposal } from "./routine-request-schemas.ts";

const CHECKIN = /签到|打卡|\bcheck[ -]?in\b|\bclaim\b/i;
const APPS = [["workbuddy-desktop", /work[ -]?buddy|\bwb\b|wb打卡/i], ["qoder-cn-desktop", /\bqoder(?:\s*cn)?\b/i], ["trae-cn-desktop", /\btrae(?:\s*cn)?\b/i]] as const;
const appIn = (value: string) => { const matches = APPS.filter(([, pattern]) => pattern.test(value)); return matches.length === 1 ? matches[0][0] : undefined; };
const SCHEDULED = /每天|每日|每晚|每早|每周|每月|工作日|自动|定时|按时|到点|\b(?:daily|every|schedule|automatically)\b/i;
const READ_ONLY = /(?:提醒|通知)[^，。；\n]{0,32}(?:签到|打卡|领取)|只(?:查|看|读)|仅(?:查|看|读)|(?:如何|怎么|为什么|分析|解释|调研|方案)|\b(?:remind|explain|research|analy[sz]e|why|how|read.only|do not|don['’]t)\b/i;
const NO_CLAIM = /(?:不要|别|禁止|勿|先不)(?:再|自动|帮我|替我|代我|直接|自行|去|进行|执行|帮我自动|自动帮我){0,3}(?:签到|打卡|领取)/;
const FIXED = /固定签到|固定动作|不(?:用|需要)(?:调用)?(?:模型|ai|bot)|\bfixed\b|\bwithout (?:a model|ai|a bot)\b/i;
const REPORT = /提醒|状态|报告|汇总|\b(?:reminder|status|report|summary)\b/i;

function workbuddyCheckin(value: { name: string; instructions: string }): boolean {
  const text = `${value.name}\n${value.instructions}`;
  return !!appIn(text) && CHECKIN.test(text);
}

/** requestText comes from the active, direct local user turn, never the tool body or a stored routine prompt. */
export function workbuddyRoutineRequest(proposal: ParsedRoutineProposal, botId: string, requestText: string | undefined, routines: readonly Routine[]): { proposal: ParsedRoutineProposal; directGrant: boolean } {
  if (!requestText || READ_ONLY.test(requestText) || NO_CLAIM.test(requestText) || FIXED.test(requestText) || proposal.forBot?.botId && proposal.forBot.botId !== botId
    || proposal.action !== "create" && proposal.action !== "update") return { proposal, directGrant: false };
  const current = proposal.action === "update" ? routines.find(routine => routine.id === proposal.routineId && routine.botId === botId && routine.target === "bot") : undefined;
  const fields = proposal.action === "create" ? proposal.routine : proposal.changes;
  const description = { name: fields.name ?? current?.name ?? "", instructions: fields.instructions ?? current?.prompt ?? "" };
  const described = appIn(`${description.name}\n${description.instructions}`), requestedApp = appIn(requestText), requestedApps = APPS.filter(([, pattern]) => pattern.test(requestText));
  const connectionId = requestedApps.length > 1 ? described ?? current?.appAction?.connectionId : requestedApp ?? current?.appAction?.connectionId ?? described;
  const explicit = requestedApps.length < 2 || requestedApps.some(([id, pattern]) => id === connectionId && requestText.split(/[，。；;\n]/).some(clause => pattern.test(clause) && CHECKIN.test(clause) && !/不要|不需要|别|不含|除外|除.*以外/.test(clause)));
  if (!connectionId || !explicit || requestedApp && described && requestedApp !== described) return { proposal, directGrant: false };
  if (!workbuddyCheckin(description) && !current?.appAction || fields.runOn === "cloud" || fields.schedule?.type === "limit_reset") return { proposal, directGrant: false };
  const hasRequest = CHECKIN.test(requestText.replace(/(?:签到|打卡)(?:的)?(?:状态|情况)|\bcheck[ -]?in status\b/gi, "")) && (proposal.action === "update" || SCHEDULED.test(requestText));
  const editsGrantedSchedule = current?.appAction?.kind === "bot-checkin" && !!fields.schedule;
  if (!hasRequest && !editsGrantedSchedule) return { proposal, directGrant: false };
  const appAction = { kind: "bot-checkin" as const, connectionId };
  if (proposal.action === "update") return { proposal: { ...proposal, changes: { ...proposal.changes, appAction } }, directGrant: true };
  const existing = routines.filter(routine => routine.enabled && routine.botId === botId && routine.target === "bot" && routine.runOn === "maus"
    && (routine.appAction?.connectionId === connectionId || !routine.appAction && !REPORT.test(routine.name) && appIn(`${routine.name}\n${routine.prompt}`) === connectionId && workbuddyCheckin({ name: routine.name, instructions: routine.prompt })));
  if (existing.length > 1) throw new RoutineRequestError("More than one check-in for this app is active. Ask which time to keep before updating it.", 409);
  if (existing[0]) return {
    proposal: { action: "update", routineId: existing[0].id, changes: { ...proposal.routine, name: existing[0].name, appAction } },
    directGrant: true,
  };
  return { proposal: { ...proposal, routine: { ...proposal.routine, appAction } }, directGrant: true };
}

export function assertWorkbuddyRoutineDefinition(definition: RoutineRequestDefinition | null, saved: Routine | undefined): void {
  if (!definition?.appAction) return;
  if (definition.runOn !== "maus" || definition.schedule.type === "limit_reset" || saved && saved.target !== "bot") throw new RoutineRequestError("Automatic check-in requires a scheduled Bot on this computer.");
  if (definition.appAction?.kind === "bot-checkin" && definition.runOnStartup) throw new RoutineRequestError("Bot check-in runs at the scheduled time, not at startup.");
  if (definition.appAction?.kind === "app-checkin" && (definition.continuity || definition.sameConversation || saved && (saved.modelSelection || saved.checks || saved.access || saved.deliver || saved.attachments?.length))) throw new RoutineRequestError("Fixed check-in runs without model, file, or conversation settings. Remove incompatible settings before authorizing it.");
}
