import { readFileSync } from "node:fs";
import { writeFileAtomic } from "../atomic.ts";
import { engineFailureKind } from "../drivers/engine-errors.ts";
import { classifyError } from "../drivers/retry.ts";
import { LimitNotices, limitNoticeText, signedOutNoticeText } from "../limit-notices.ts";
import { UNNAMED_LIMIT_MS } from "../limit-resets.ts";
import type { ModelSelection, RuntimeEvent } from "../contracts.ts";

export type ModelLimitScope = "engine" | "model" | "credits" | "signed-out";
export const SIGNED_OUT_REPEAT_MS = 24 * 60 * 60_000;
export const MODEL_HOLD_MS = 6 * 60 * 60_000;
const SIGNED_OUT_STRETCH_MS = 30 * SIGNED_OUT_REPEAT_MS;
export interface ModelHold { until: number; resetsAt?: number; scope: "model" | "credits" }

interface Bot { id: string; name: string }

export interface ModelLimitsDeps {
  file: string;
  holdsFile?: string;
  engineName(instanceId: string): string;
  tell(bot: Bot, text: string): void;
  where?: string;
  signedOutNoticed?(instanceId: string): void;
  botsOn?(instanceId: string): Bot[];
  now?(): number;
}

/** ACP also reports an exhausted account as auth_required; signing in does not fix a usage limit. */
export function signedOutStop(stopReason: string | null | undefined, said: string | undefined): boolean {
  return stopReason === "auth_required" && !(said && (engineFailureKind(said) === "credits" || classifyError({ text: said }).reason === "quota"));
}

export function createModelLimits(deps: ModelLimitsDeps) {
  const now = deps.now ?? Date.now;
  const notices = new LimitNotices(deps.file, now);
  const signedOut = new Map<string, number>();
  const heldModels = new Map<string, ModelHold>();
  const setupSaid = new Map<string, string>();
  const modelKey = (selection: ModelSelection) => `${selection.instanceId}\u0000${selection.model}`;
  const signedOutKey = (instanceId: string) => `signed-out\u0000${instanceId}`;
  const incidentKey = (botId: string) => `incident\u0000${botId}`;
  const limitedKey = (from: ModelSelection, scope: ModelLimitScope) => scope === "engine" ? from.instanceId
    : scope === "signed-out" ? signedOutKey(from.instanceId) : modelKey(from);

  if (deps.holdsFile) {
    try {
      const saved = JSON.parse(readFileSync(deps.holdsFile, "utf8")) as { models?: Record<string, ModelHold>; signedOut?: Record<string, number> };
      for (const [key, hold] of Object.entries(saved?.models ?? {})) {
        if (Number.isFinite(hold?.until) && hold.until > now() && (hold.scope === "model" || hold.scope === "credits")) heldModels.set(key, hold);
      }
      for (const [instanceId, at] of Object.entries(saved?.signedOut ?? {})) {
        if (Number.isFinite(at) && at > now() - SIGNED_OUT_STRETCH_MS) signedOut.set(instanceId, at);
      }
    } catch { /* no saved sign-outs */ }
  }

  const save = (): void => {
    if (!deps.holdsFile) return;
    try {
      writeFileAtomic(deps.holdsFile, JSON.stringify({ models: Object.fromEntries(heldModels), signedOut: Object.fromEntries(signedOut) }), { mode: 0o600 });
    } catch (error) {
      console.error(`model limits: could not save sign-outs: ${error instanceof Error ? error.message : String(error)}`);
    }
  };

  const modelHeld = (selection: ModelSelection): ModelHold | null => {
    const held = heldModels.get(modelKey(selection));
    if (!held) return null;
    if (held.until > now()) return held;
    heldModels.delete(modelKey(selection));
    save();
    return null;
  };
  const holdModel = (selection: ModelSelection, scope: "model" | "credits", resetsAt?: number): void => {
    const at = now(), named = resetsAt !== undefined && resetsAt > at ? resetsAt : undefined;
    heldModels.set(modelKey(selection), { until: Math.min(named ?? at + UNNAMED_LIMIT_MS, at + MODEL_HOLD_MS), ...(named ? { resetsAt: named } : {}), scope });
    save();
  };
  const noteSignedOut = (instanceId: string): void => {
    const first = !signedOut.has(instanceId);
    signedOut.set(instanceId, now());
    save();
    if (first) deps.signedOutNoticed?.(instanceId);
  };
  const signedIn = (instanceId: string): void => {
    if (!signedOut.delete(instanceId)) return;
    save();
    notices.endedEverywhere(signedOutKey(instanceId));
  };
  const worked = (botId: string, selection: ModelSelection): void => {
    for (const who of [botId, incidentKey(botId)]) {
      notices.ended(who, selection.instanceId);
      notices.ended(who, modelKey(selection));
    }
    if (heldModels.delete(modelKey(selection))) save();
    signedIn(selection.instanceId);
  };

  return {
    modelHeld,
    holdModel,
    noteSignedOut,
    signedIn,
    stillSignedOut: (instanceId: string): boolean => signedOut.has(instanceId),
    noteRuntimeEvent(botId: string, selection: ModelSelection | undefined, event: RuntimeEvent): void {
      if (event.type === "runtime.error" && event.setup) setupSaid.set(event.threadId, event.message);
      const said = event.type === "turn.completed" || event.type === "session.exited" ? setupSaid.get(event.threadId) : undefined;
      if (said !== undefined) setupSaid.delete(event.threadId);
      if (!selection) return;
      if (event.type === "runtime.error" && (event.limit === "model" || event.limit === "credits")) {
        for (const model of event.limitModels?.length ? event.limitModels : [selection.model]) holdModel({ ...selection, model }, event.limit, event.limitResetsAt);
      } else if (event.type === "turn.completed" && event.ok) worked(botId, selection);
      else if (event.type === "turn.completed" && signedOutStop(event.stopReason, said)) noteSignedOut(selection.instanceId);
    },
    tell(bot: Bot, from: ModelSelection, facts: { resetsAt?: number; scope?: ModelLimitScope }): string | null {
      const scope = facts.scope ?? "engine", signOut = scope === "signed-out";
      const first = notices.first(bot.id, limitedKey(from, scope), signOut ? now() + SIGNED_OUT_STRETCH_MS : facts.resetsAt);
      const scheduled = signOut && notices.due("every-bot", limitedKey(from, scope), SIGNED_OUT_REPEAT_MS);
      if (!first && !scheduled) return null;
      const engine = scope === "model" || scope === "credits" ? `${deps.engineName(from.instanceId)} ${from.model}` : deps.engineName(from.instanceId);
      const text = signOut ? signedOutNoticeText({ engine, bot: bot.name, where: deps.where ?? "on this computer", stuck: deps.botsOn?.(from.instanceId).map(one => one.name) })
        : limitNoticeText({ engine, bot: bot.name, resetsAt: facts.resetsAt, credits: scope === "credits" });
      deps.tell(bot, text);
      return text;
    },
    firstIncident(botId: string, from: ModelSelection, scope: ModelLimitScope = "engine", resetsAt?: number): boolean {
      return notices.first(incidentKey(botId), limitedKey(from, scope), scope === "signed-out" ? now() + SIGNED_OUT_STRETCH_MS : resetsAt);
    },
    worked,
  };
}
