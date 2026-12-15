import { useState } from "react";
import { createRoot } from "react-dom/client";
import { ModelPicker } from "@/components/ModelPicker";
import { loadLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot, type InstanceInfo } from "@/state/store";
import "@/styles.css";

const parameters = new URLSearchParams(location.search);
await loadLocale(parameters.get("lang") ?? "zh");
document.documentElement.dataset.skin = parameters.get("skin") ?? "daylight";
const instances: InstanceInfo[] = [
  { instanceId: "deepseek", driverKind: "pi-agent", displayName: "Deepseek", access: "api", snapshot: { state: "available", authenticated: true }, models: { default: "deepseek-flash", options: [{ id: "deepseek-flash", label: "deepseek-flash", imageInput: "supported" }] }, ...(parameters.has("preset") ? { icon: { kind: "preset", preset: "deepseek" } as const } : {}) },
  { instanceId: "glm", driverKind: "pi-agent", displayName: "GLM", access: "api", snapshot: { state: "available", authenticated: true }, models: { default: "glm-5.3-flash", options: [{ id: "glm-5.3-flash", label: "glm-5.3-flash", imageInput: "supported" }] } },
];
if (parameters.has("long")) instances[0]!.models.options.push({ id: "deepseek-a-model-with-an-intentionally-long-name-for-overflow-check", label: "deepseek-a-model-with-an-intentionally-long-name-for-overflow-check", imageInput: "unsupported" });
const bot: Bot = { id: "daily", name: "WB打卡鸡", title: "", description: "", color: "orange", threadId: "daily-main", mainThreadId: "daily-main", approvalMode: "ask", notifications: false, unread: false, messages: [], modelSelection: { instanceId: "deepseek", model: "deepseek-flash" } };
const actions: Action[] = [];
function Preview() {
  const [state, setState] = useState<AppState>({ ...initialState, connected: true, selectedId: bot.id, bots: [bot], instances });
  const dispatch = (action: Action) => {
    actions.push(action);
    setState(current => action.type === "setModel" ? { ...current, bots: current.bots.map(entry => entry.id === action.botId ? { ...entry, modelSelection: action.selection } : entry) } : reducer(current, action));
  };
  const current = state.bots[0]!;
  return <BotEditorStore value={{ state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }}>
    <main className="flex min-h-dvh flex-col bg-app text-ink" data-fixture-model-menu>
      <header className="flex h-[72px] shrink-0 items-center justify-end border-b border-hairline/40 bg-panel px-4"><ModelPicker bot={current} threadId={current.threadId} /></header>
      <div className="flex-1 p-6"><p className="text-sm text-ink-secondary">模型菜单隔离验证</p><output data-fixture-selection className="mt-4 block text-sm">{current.modelSelection.instanceId}/{current.modelSelection.model}</output><output data-fixture-manage className="mt-2 block text-sm">{actions.some(action => action.type === "toggleAppSettings" && action.open && action.section === "engines") ? "engines" : ""}</output></div>
    </main>
  </BotEditorStore>;
}
createRoot(document.getElementById("root")!).render(<Preview />);
