import { constants, copyFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { PI_AGENT_DRIVER, PI_AGENT_INSTANCE } from "../shared/pi-agent.ts";
import type { InstanceConfigMap, ModelSelection } from "./contracts.ts";
import { DATA_DIR, saveConfig, type AppConfig } from "./config.ts";
import { BOTS_FILE } from "./registry-store.ts";
import type { Store } from "./store.ts";
import { supportsApprovalMode } from "../shared/approval-mode.ts";
import { newBotDefaultsSchema } from "./new-bot-defaults.ts";
import type { RoutineManager } from "./routines.ts";

function backupFile(source: string, name: string): void {
  const backup = join(DATA_DIR, name);
  if (existsSync(source) && !existsSync(backup)) copyFileSync(source, backup, constants.COPYFILE_EXCL);
}

export function piDefaultSelection(instances: InstanceConfigMap): ModelSelection {
  for (const [instanceId, entry] of Object.entries(instances)) {
    if (entry.driver !== PI_AGENT_DRIVER || entry.enabled === false) continue;
    const config = entry.config as { models?: string[] } | undefined;
    if (Array.isArray(config?.models) && typeof config.models[0] === "string" && config.models[0].trim()) return { instanceId, model: config.models[0] };
  }
  return { instanceId: PI_AGENT_INSTANCE, model: "" };
}

export function migratePiConfig(cfg: AppConfig, instances: InstanceConfigMap): void {
  const native = (selection?: ModelSelection) => selection && instances[selection.instanceId]?.driver !== PI_AGENT_DRIVER;
  const badDefaults = native(cfg.defaultModelSelection) || native(cfg.newBotDefaults?.profile.modelSelection);
  const badLevel = cfg.newBotDefaults?.profile.approvalMode && !supportsApprovalMode(PI_AGENT_DRIVER, cfg.newBotDefaults.profile.approvalMode);
  if (!badDefaults && !badLevel) return;
  backupFile(join(DATA_DIR, "config.json"), "config-before-pi-runtime-v1.json");
  const patch: Partial<AppConfig> = {};
  if (badDefaults || badLevel) {
    const target = piDefaultSelection(instances);
    patch.newBotDefaults = newBotDefaultsSchema.parse({ ...cfg.newBotDefaults, profile: { ...cfg.newBotDefaults?.profile,
      ...(badDefaults ? { modelSelection: target.model ? target : undefined } : {}), ...(badLevel ? { approvalMode: "ask", alwaysAllow: [] } : {}) } });
  }
  saveConfig(patch);Object.assign(cfg, patch);
  if (badDefaults) {
    if (patch.newBotDefaults?.profile.modelSelection) cfg.defaultModelSelection = patch.newBotDefaults.profile.modelSelection;
    else delete cfg.defaultModelSelection;
  }
}

export function migratePiRoutines(routines: Pick<RoutineManager, "listRoutines" | "update">, instances: InstanceConfigMap): void {
  const old = routines.listRoutines().filter((routine) => routine.modelSelection && instances[routine.modelSelection.instanceId]?.driver !== PI_AGENT_DRIVER);
  if (!old.length) return;
  backupFile(join(DATA_DIR, "routines.json"), "routines-before-pi-runtime-v1.json");
  for (const routine of old) routines.update(routine.id, { modelSelection: null });
}

export function migratePiBots(store: Store, instances: InstanceConfigMap, fallback: ModelSelection): void {
  backupFile(BOTS_FILE, "bots-before-pi-runtime-v1.json");
  const target = instances[fallback.instanceId]?.driver === PI_AGENT_DRIVER && fallback.model ? fallback : piDefaultSelection(instances);
  for (const bot of store.bots) {
    const canonical = store.ensureContinuousChat(bot.id);
    const patch: Parameters<Store["patchBot"]>[1] = {};
    if (instances[bot.modelSelection.instanceId]?.driver !== PI_AGENT_DRIVER || !bot.modelSelection.model) patch.modelSelection = target;
    if (bot.approvalMode && !supportsApprovalMode(PI_AGENT_DRIVER, bot.approvalMode)) { patch.approvalMode = "ask";patch.autoApprove = false; }
    if (Object.keys(patch).length) store.patchBot(bot.id, patch);
    for (const task of store.tasks(bot.id)) {
      const updates: Parameters<Store["patchTask"]>[2] = {};
      if ((task === canonical || task.routineRunId || task.openedBy) && task.modelSelection && instances[task.modelSelection.instanceId]?.driver !== PI_AGENT_DRIVER) updates.modelSelection = undefined;
      if (task.approvalMode && !supportsApprovalMode(PI_AGENT_DRIVER, task.approvalMode)) { updates.approvalMode = "ask";updates.autoApprove = false; }
      if (Object.keys(updates).length) store.patchTask(bot.id, task.threadId, updates);
    }
  }
}
