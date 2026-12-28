import { isDeepStrictEqual } from "node:util";
import { runsOnce } from "../shared/limit-reset.ts";
import type { RoutineRequestDefinition, RoutineRequestOperation, RoutineRequestChanges, RoutineRequestSchedule, RoutineRequestScheduleChanges } from "../shared/routine-request.ts";
import { RoutineRequestError, routineProposalSchema, type RoutineToolDefinitionInput } from "./routine-request-schemas.ts";
import { scheduleText } from "./routine-card-copy.ts";
import { parseRoutineProgress } from "./routine-state.ts";
import { PROGRESS_GUIDANCE, trackingInstructions } from "./routine-progress.ts";
import { redactSecrets, redactSecretsInText } from "./redact.ts";

type Definition = RoutineRequestDefinition;
type Field = Exclude<keyof Definition, "initialStateJson">;
export class RoutineUnchanged extends Error {}

export function initialProgress(input: RoutineToolDefinitionInput) {
  if (input.initialStateJson === undefined) return {};
  if (input.appAction || input.runOn === "cloud" || input.schedule.type === "limit_reset") throw new RoutineRequestError("Initial progress requires a local Bot schedule.");
  try {
    const state = parseRoutineProgress(input.initialStateJson);
    const initialStateJson = JSON.stringify(state);
    if (JSON.stringify(redactSecrets(state)) !== initialStateJson) throw new Error("Private data");
    return { initialStateJson };
  } catch {
    throw new RoutineRequestError("Supply a JSON object up to 32 KiB without credentials as initial_state_json.");
  }
}

export function routineStorageNotice(operation: RoutineRequestOperation, request: string | undefined, zh: boolean) {
  const actionDefinition = operation.action === "create" ? operation.routine : operation.action === "update" ? operation.changes : undefined;
  const instructions = actionDefinition?.instructions;
  const fileProgress = instructions && trackingInstructions(instructions);
  if (fileProgress && !trackingInstructions(request ?? "")) throw new RoutineRequestError(PROGRESS_GUIDANCE);
  if (operation.action === "create" && operation.forBot && operation.routine.initialStateJson) throw new RoutineRequestError("Cannot initialize another bot's progress.");
  const initial = operation.action === "create" && operation.routine.initialStateJson;
  const notes: string[] = [];
  if (initial || instructions && /routine_state_(?:read|update)|routine_log_append/u.test(instructions)) {
    notes.push(zh ? "进度由 AI Bot 保存，仅供本任务使用。" : "AI Bot saves progress for this task only.");
  }
  if (fileProgress || instructions && /computer_write_file|(?:保存|写入|导出|覆盖|\b(?:save|export|write|overwrite)\b).{0,80}(?:文件|表格|excel|csv|file|\.\w{2,5}\b)/iu.test(instructions)) {
    notes.push(zh ? "此任务会写入文件，执行时仍需检查文件权限。" : "This task writes files. File permissions still apply on each run.");
  }
  return notes.join(" ");
}

export function reserveRoutineChanges(claims: Set<string> | undefined, operations: RoutineRequestOperation[]) {
  if (!claims) return;
  const keys = operations.flatMap(op => op.action === "create"
    ? ["new:" + op.routine.name, "definition:" + JSON.stringify({ ...op.routine, name: undefined })]
    : [op.routineId]);
  if (keys.some(key => claims.has(key))) throw new RoutineRequestError("Already requested this task in this turn. Do not retry. Report the outcome.", 409);
  for (const key of keys) claims.add(key);
}

export type RoutineReview = (request: string, change: Record<string, unknown>) => Promise<boolean>;

const labels: Record<Field, string> = {
  name: "名称", instructions: "任务指令", schedule: "计划", timing: "执行时间", resultMode: "结果回报", runOn: "运行位置",
  durationMinutes: "日历时长", timeoutMinutes: "超时限制", continuity: "沿用报告", sameConversation: "沿用对话",
  overlap: "重叠处理", runOnStartup: "启动时运行", appAction: "应用授权",
};

function normalized(value: Definition) {
  return JSON.parse(JSON.stringify({ resultMode: "chat", timing: { type: "exact" }, continuity: false,
    sameConversation: false, overlap: "skip", runOnStartup: false, ...value })) as Definition;
}

export function effectiveSchedule(
  current: RoutineRequestSchedule,
  incoming: RoutineRequestScheduleChanges,
): RoutineRequestSchedule {
  if (incoming.type === "cron" || incoming.type === "limit_reset") return { ...incoming };
  if (incoming.type !== "interval") {
    return incoming.type === "once"
      ? { type: "once", at: incoming.at }
      : { ...incoming, weekdays: [...incoming.weekdays] };
  }
  const previous = current.type === "interval" ? current : undefined;
  const merged: Extract<RoutineRequestSchedule, { type: "interval" }> = {
    type: "interval",
    everyMinutes: incoming.everyMinutes,
    ...(incoming.timeZone ?? previous?.timeZone ? { timeZone: incoming.timeZone ?? previous?.timeZone } : {}),
    ...(incoming.anchorAt !== undefined
      ? { anchorAt: incoming.anchorAt }
      : previous?.anchorAt !== undefined
        ? { anchorAt: previous.anchorAt }
        : {}),
  };
  const weekdays = incoming.weekdays === undefined ? previous?.weekdays : incoming.weekdays;
  if (weekdays !== undefined && weekdays !== null) merged.weekdays = [...weekdays];
  const window = incoming.window === undefined ? previous?.window : incoming.window;
  if (window !== undefined && window !== null) merged.window = { ...window };
  const endsAt = incoming.endsAt === undefined ? previous?.endsAt : incoming.endsAt;
  if (endsAt !== undefined && endsAt !== null) merged.endsAt = endsAt;
  return merged;
}

export function updatedDefinition(base: RoutineRequestDefinition, patch: RoutineRequestChanges): RoutineRequestDefinition {
  const { schedule, timeoutMinutes, ...changes } = patch;
  const merged: RoutineRequestDefinition = {
    ...base,
    ...changes,
    ...(schedule === undefined ? {} : { schedule: effectiveSchedule(base.schedule, schedule) }),
  };
  if (timeoutMinutes === null) delete merged.timeoutMinutes;
  else if (timeoutMinutes !== undefined) merged.timeoutMinutes = timeoutMinutes;
  if (runsOnce(merged.schedule)) delete merged.runOnStartup;
  return merged;
}

export function routineDiff(before: Definition, after: Definition, zone: string, zh: boolean) {
  const from = normalized(before), to = normalized(after);
  const fields = (Object.keys(labels) as Field[]).filter(key => !isDeepStrictEqual(from[key], to[key]));
  const show = (key: Field, data: Definition) => {
    if (key === "schedule") {
      const schedule = data.schedule;
      return scheduleText(schedule, "timeZone" in schedule && schedule.timeZone || zone, undefined, zh ? "zh" : "en");
    }
    if (key === "appAction") return data.appAction ? redactSecretsInText([data.appAction.connectionId, data.appAction.accountName, data.appAction.kind].filter(Boolean).join(" · ")) : "—";
    if (key === "timing" && data.timing) {
      const t = data.timing;
      if (t.type === "exact") return zh ? "准时" : "Exact";
      return zh ? "提前 " + t.earlyMinutes + " 至延后 " + t.lateMinutes + " 分钟" : "-" + t.earlyMinutes + " / +" + t.lateMinutes + " min";
    }
    const v = data[key];
    if (v === undefined) return zh ? "默认" : "Default";
    if (typeof v === "boolean") return zh ? v ? "开" : "关" : v ? "On" : "Off";
    if (zh && key === "resultMode") return v === "chat" ? "回报到聊天" : "静默";
    return redactSecretsInText(typeof v === "string" ? v : JSON.stringify(v));
  };
  const line = (key: Field) => (zh ? labels[key] : key) + "   " + show(key, from) + " → " + show(key, to);
  return { fields, text: fields.map(line).join("\n"), details: fields.filter(key => key !== "schedule").map(line).join("\n") };
}

const discussion = /[?？]|^\s*(?:请|帮我|麻烦)?(?:查看|查询|显示|列出|查一下|查查|看下|看一下|检查|show|list|inspect|review)|为什么|怎么|是否|是不是|如何|分析|解释|讨论|建议|方案|先别|不要|不用改|先不|别改|只读|优化|检查一下|看看|为何|能否|能不能|可否|可以吗|禁止|别动|无需|不需要|合理吗|\b(?:why|how|should|show|list|explain|discuss|analy[sz]e|suggest|don't|do not)\b/i;
const intent = {
  create: /创建|新建|安排|添加|设置|每天|每周|每月|每隔|工作日|提醒我|\b(?:set up|schedule|create|add|every|daily|weekly|remind)\b/i,
  update: /改为|改成|修改|更改|调整|更新|改到|改名|换成|设置为|\b(?:change|edit|update|move|rename|reschedule)\b/i,
  pause: /暂停|停用|停止|\b(?:pause|disable|stop)\b/i,
  resume: /恢复|启用|重启|重新开启|\b(?:resume|enable|restart)\b/i,
  run_now: /立即|现在|跑一次|执行一次|\brun(?:_now)?\b/i,
};

export function requestsRetry(text: string) {
  return !discussion.test(text) && !/不用|先别|别再|取消|不要|无需|暂停|停止|\b(?:never|cancel|stop|not)\b/i.test(text)
    && /重试|重跑|重新(?:运行|执行|跑)|再(?:运行|执行|跑)(?:一遍|一次|下)|\b(?:retry|rerun|run again)\b/i.test(text);
}

export async function routineGrant(operation: RoutineRequestOperation, definition: Definition | null, before: Definition | null,
  request: string | undefined, full: boolean, review?: RoutineReview) {
  if (!request?.trim() || discussion.test(request) || operation.forBot || operation.action === "delete" || !definition) return null;
  const app = definition.appAction;
  if (app && (!before?.appAction || !isDeepStrictEqual(before.appAction, app) || operation.action === "resume"
    || operation.action === "update" && !!operation.changes.appAction)) return null;
  if (definition.runOn === "cloud" && before?.runOn !== "cloud") return null;
  const instructions = operation.action === "create" ? definition.instructions : operation.action === "update" ? operation.changes.instructions : undefined;
  if (instructions && instructions !== before?.instructions && /发送|转发|付款|支付|删除|覆盖|授权|凭据|密码|上传|外发|\b(?:send|forward|pay|delete|overwrite|grant|upload|credentials?)\b/i.test(instructions)) return null;
  if (full) {
    if (!intent[operation.action].test(request)) return null;
    if (operation.action === "update") {
      if (instructions && instructions !== before?.instructions && !/指令|任务内容|要求|instructions?|prompt/i.test(request)) return null;
      if (operation.changes.name && operation.changes.name !== before?.name && !/名称|名字|改名|命名|name|rename/i.test(request)) return null;
      if (operation.changes.resultMode && !/回报|静默|通知|结果|silent|report|notify/i.test(request)) return null;
      if (operation.changes.runOnStartup !== undefined && !/启动|开机|start/i.test(request)) return null;
    }
    return "full-access" as const;
  }
  if (!review) return null;
  try {
    return await review(request, { operation, before, after: definition }) ? "auto-review" as const : null;
  } catch { return null; }
}

export function mergeRoutineUpdates(proposals: unknown[]) {
  const entries = proposals.map(proposal => {
    const parsed = routineProposalSchema.safeParse(proposal);
    if (!parsed.success) throw new RoutineRequestError("Invalid schedule change.");
    return parsed.data;
  });
  const updates = new Map<string, Extract<typeof entries[number], { action: "update" }>>();
  return entries.filter(item => {
    if (item.action !== "update" || item.forBot) return true;
    const previous = updates.get(item.routineId);
    if (!previous) { updates.set(item.routineId, item); return true; }
    for (const [key, value] of Object.entries(item.changes)) {
      if (Object.hasOwn(previous.changes, key) && !isDeepStrictEqual(previous.changes[key as keyof typeof previous.changes], value)) {
        throw new RoutineRequestError("Conflicting changes to one routine. Ask the user which value to keep.");
      }
    }
    Object.assign(previous.changes, item.changes);
    return false;
  });
}
