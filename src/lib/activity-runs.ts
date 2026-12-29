import type { Message } from "@/state/store";
import { formatElapsed } from "@/lib/working-time";
import { t } from "@/lib/i18n";
import { activityText } from "@/lib/activity-text";
import { legacyRetry } from "./peer-approval";
import { failedTurnCause } from "../../shared/failed-turn";
import { isStoppedTurnName } from "../../shared/client-cancel";
import { localDay } from "@/lib/transcript-derivations";
import { isCommunicationActivity } from "./communication-card-data";
import { applicationRequest } from "../../shared/application-task";
import { weclawCreations } from "./application-sessions";
import { toolSurfaceKind } from "../../shared/tool-surface";

export type ActivityTranscriptItem =
  | { kind: "message"; message: Message; queries?: Message[] }
  | { kind: "run"; id: string; messages: Message[] };

export type TranscriptItem =
  | ActivityTranscriptItem
  | { kind: "browser"; id: string; messages: Message[] }
  | { kind: "turn"; id: string; turnId: string; label: string; messages: Message[] };

export function statusActivity(message: Message): { kind: "recovery" | "notice" | "stopped"; text: string } | null {
  const tool = message.kind === "activity" ? message.tool : undefined;
  const name = tool?.name;
  if (name?.startsWith("recovery:")) return { kind: "recovery", text: activityText(tool!, name.slice("recovery:".length).trim()) };
  if (name?.startsWith("notice:")) return { kind: "notice", text: activityText(tool!, name.slice("notice:".length).trim()) };
  if (name && isStoppedTurnName(name)) return { kind: "stopped", text: name.slice("stopped:".length).trim() };
  return null;
}

export function isRecoveryActivity(message: Message): boolean {
  return statusActivity(message)?.kind === "recovery";
}

export function isStatusActivity(message: Message): boolean {
  return statusActivity(message) !== null;
}

export function isToolStep(message: Message): message is Message & { tool: NonNullable<Message["tool"]> } {
  const tool = message.tool;
  if (message.kind !== "activity" || !tool) return false;
  if (tool.gitReceipt || tool.codexOverview || message.comm || message.threadRef || message.relay || message.checkBack || message.dataResult || isStatusActivity(message) || applicationRequest(message) || isCommunicationActivity(message)) return false;
  return failedTurnCause(tool.name) === null;
}

function foldable(message: Message): boolean {
  return isToolStep(message) && message.tool.ok === true;
}

export function isBrowserStep(message: Message): boolean {
  return message.role === "bot" && !message.from && !message.relay && !message.inbox &&
    isToolStep(message) && toolSurfaceKind(message.tool.name) === "browser";
}

export function browserIssue(message: Message) {
  const { ok, output = "", input = "" } = message.tool!;
  if (/AI Bot 已尝试提交，操作结果未知|本次已尝试操作，业务结果待核实|AI Bot 安全检查 \[already_attempted\]|"code"\s*:\s*"write_unknown"/.test(output)) return "unknown";
  if (ok !== false) return;
  if (/AI Bot 安全检查 \[|未执行该操作|"executed"\s*:\s*false/.test(output)) return "blocked";
  if (/"checkpoint"\s*:\s*\{/.test(input)) return "unknown";
  return "failed";
}

type TurnFold = Extract<TranscriptItem, { kind: "turn" }>;

const isNarration = (message: Message, turnId: string) =>
  message.role === "bot" && message.kind === "text" && message.turnId === turnId && !message.turnTerminal && message.replyRole !== "progress";

/** A turn starts with the person's last message before its first row, or with that row when nobody wrote first. */
function turnStartedAt(messages: readonly Message[], firstIndex: number, fallback: number): number {
  for (let i = firstIndex - 1; i >= 0; i -= 1) if (messages[i]!.role === "user") return messages[i]!.at;
  return messages[firstIndex]?.at ?? fallback;
}

/** "Worked for 29s", or plain "Worked" for a turn under a second. */
export function workedLabel(elapsed: number): string {
  return elapsed >= 1_000 ? t("chat.run.workedFor", { elapsed: formatElapsed(elapsed) }) : t("chat.run.worked");
}

/** How long each finished turn took, keyed by its answer's id: from its start to the answer. */
export function turnDurations(messages: readonly Message[]): Map<string, number> {
  const firstIndex = new Map<string, number>();
  const durations = new Map<string, number>();
  messages.forEach((message, index) => {
    if (!message.turnId) return;
    if (!firstIndex.has(message.turnId)) firstIndex.set(message.turnId, index);
    if (message.role !== "bot" || message.kind !== "text" || !message.turnTerminal) return;
    durations.set(message.id, Math.max(0, message.at - turnStartedAt(messages, firstIndex.get(message.turnId)!, message.at)));
  });
  return durations;
}

/** Once a turn has its answer, the rows `folded` picks go behind one "Worked for 29s" chip at the first of them. */
function settledTurnFolds(messages: Message[], folded: (message: Message, turnId: string) => boolean): {
  byAnchorId: Map<string, TurnFold>;
  hiddenIds: Set<string>;
} {
  const byAnchorId = new Map<string, TurnFold>();
  const hiddenIds = new Set<string>();

  messages.forEach((terminal, terminalIndex) => {
    if (
      terminal.role !== "bot" ||
      terminal.kind !== "text" ||
      !terminal.turnId ||
      !terminal.turnTerminal
    ) return;
    const turnId = terminal.turnId;
    const before = messages.slice(0, terminalIndex);
    const rows = before.filter((message) => folded(message, turnId));
    if (!rows.length) return;

    const firstIndex = before.findIndex((message) => message.turnId === turnId);
    const startedAt = turnStartedAt(messages, firstIndex, rows[0].at);
    const label = workedLabel(Math.max(0, terminal.at - startedAt));
    byAnchorId.set(rows[0].id, { kind: "turn", id: `turn:${turnId}`, turnId, label, messages: rows });
    for (const message of rows) hiddenIds.add(message.id);
  });

  return { byAnchorId, hiddenIds };
}

/** A room shows a member's answer, not its working notes. */
function assistantTurnFolds(messages: Message[]) {
  return settledTurnFolds(messages, isNarration);
}

/** A conversation keeps the bot's own progress lines and folds only its finished tool steps. */
function toolStepFolds(messages: Message[]) {
  return settledTurnFolds(messages, (message, turnId) => message.turnId === turnId && foldable(message) && !isBrowserStep(message));
}

export function roomTurnFolds(messages: Message[]): {
  byTerminalId: Map<string, TurnFold>;
  hiddenIds: Set<string>;
} {
  const { byAnchorId, hiddenIds } = assistantTurnFolds(messages);
  const terminals = new Map<string, string>();
  for (const message of messages) {
    if (message.role === "bot" && message.kind === "text" && message.turnId && message.turnTerminal) terminals.set(message.turnId, message.id);
  }
  const byTerminalId = new Map<string, TurnFold>();
  for (const fold of byAnchorId.values()) {
    const terminalId = terminals.get(fold.turnId);
    if (terminalId) byTerminalId.set(terminalId, fold);
  }
  return { byTerminalId, hiddenIds };
}

function group(messages: Message[], foldAssistantTurns: boolean): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  const folds = foldAssistantTurns
    ? toolStepFolds(messages)
    : { byAnchorId: new Map<string, TurnFold>(), hiddenIds: new Set<string>() };
  const queries = new Map<string, Extract<ActivityTranscriptItem, { kind: "message" }>>();
  const creations = weclawCreations(messages);
  const paired = new Set(creations.values());
  const timeouts = new Set<string>();
  let run: Message[] = [];
  const flush = () => {
    if (run.length > 1) items.push({ kind: "run", id: `run:${run[0].id}`, messages: run });
    else for (const message of run) items.push({ kind: "message", message });
    run = [];
  };
  let browser: Extract<TranscriptItem, { kind: "browser" }> | undefined;
  for (const message of messages) {
    if (foldAssistantTurns && isBrowserStep(message)) {
      flush();
      const first = browser?.messages[0];
      if (!browser || !first || !message.turnId || first.turnId !== message.turnId ||
          first.requestMessageId !== message.requestMessageId || localDay(first.at) !== localDay(message.at)) {
        browser = { kind: "browser", id: `browser:${message.id}`, messages: [] };
        items.push(browser);
      }
      browser.messages.push(message);
      continue;
    }
    browser = undefined;
    const turn = folds.byAnchorId.get(message.id);
    if (turn) {
      flush();
      items.push(turn);
      continue;
    }
    if (folds.hiddenIds.has(message.id) || message.reaction || paired.has(message)) continue;
    if (foldable(message)) {
      const first = run[0];
      if (
        first &&
        (first.role !== message.role ||
          first.from?.botId !== message.from?.botId ||
          localDay(first.at) !== localDay(message.at))
      ) {
        flush();
      }
      run.push(message);
      continue;
    }
    flush();
    if (message.threadRef && message.tool) {
      const approval = message.tool.peerApproval;
      if (approval?.retryFor && timeouts.has(approval.retryFor)) continue;
      if (approval?.status === "timeout") timeouts.add(message.id);
      if (!approval && message.tool.nameCode === "chat.notice.teammateNeedsInput") {
        const last = items.at(-1);
        if (last?.kind === "message" && last.message.tool) {
          const peerApproval = legacyRetry(last.message, message);
          if (peerApproval) {
            last.message = { ...last.message, tool: { ...last.message.tool, peerApproval } };
            continue;
          }
        }
      }
    }
    if (message.kind === "options" || message.role === "user" || message.turnTerminal) queries.clear();
    const creation = creations.get(message.id);
    if (creation) {
      items.push({ kind: "message", message, queries: [creation, message] });
      continue;
    }
    if (message.turnId && isCommunicationActivity(message)) {
      const key = JSON.stringify([message.turnId, message.from?.botId, message.role]);
      const anchor = queries.get(key);
      if (anchor) {
        (anchor.queries ??= [anchor.message]).push(message);
        continue;
      }
      const item = { kind: "message", message } as const;
      queries.set(key, item);
      items.push(item);
      continue;
    }
    items.push({ kind: "message", message });
  }
  flush();
  return items;
}

export function groupActivityRuns(messages: Message[]): ActivityTranscriptItem[] {
  return group(messages, false) as ActivityTranscriptItem[];
}

export function groupTranscript(messages: Message[]): TranscriptItem[] {
  return group(messages, true);
}

const MAX_NAMES = 3;

export function describeRun(messages: Message[], label: (tool: NonNullable<Message["tool"]>) => string = (tool) => tool.label ?? activityText(tool, tool.name)): string {
  const counts = new Map<string, number>();
  for (const message of messages) {
    const name = message.tool ? label(message.tool) : "";
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
  const names = [...counts].map(([name, count]) => (count > 1 ? `${name} ×${count}` : name));
  const shown = names.slice(0, MAX_NAMES).join(", ");
  const rest = names.length > MAX_NAMES ? ` ${t("chat.run.more", { count: names.length - MAX_NAMES })}` : "";
  return t("chat.run.steps", { count: messages.length, tools: `${shown}${rest}` });
}
