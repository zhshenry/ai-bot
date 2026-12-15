import { useReducer } from "react";
import { createRoot } from "react-dom/client";
import { BotEditorStore, initialState, reducer, type AppState, type Bot, type Message, type useStore } from "@/state/store";
import { BotSettingsDialog } from "@/components/BotSettingsDialog";
import { SettingsModal } from "@/components/SettingsModal";
import { loadLocale } from "@/lib/i18n";
import { applySkin } from "@/lib/skins";
import "@/styles.css";

const params = new URLSearchParams(location.search);
await loadLocale(params.get("lang") ?? "zh");
applySkin(params.get("skin") === "midnight" ? "midnight" : "daylight");
const messages: Message[] = Array.from({ length: 24 }, (_, index) => ({ id: `file-${index}`, role: "bot", kind: "text", at: index + 1, text: "隔离文件示例", attachments: [{ kind: "file", path: `/tmp/settings-panel-fixture-${index}.txt`, name: `资料文件 ${index + 1}.txt`, mime: "text/plain" }] }));
const bot: Bot = { id: "settings-panel-fixture", threadId: "fixture-thread", name: "示例 Bot", title: "设置与详情独立验证", description: "", color: "orange", notifications: false, unread: false, busy: false, messages, tasks: [], approvalMode: "ask", modelSelection: { instanceId: "fixture", model: "fixture" } };

function Preview() {
  const [state, dispatch] = useReducer(reducer, { ...initialState, bots: [bot], selectedId: bot.id, settingsOpen: !params.has("closed"), activeRightPanel: "bot",
    config: { rooms: { turnTimeoutMinutes: 5 } } } as AppState);
  const value = { state, dispatch, flushBotPatches: async () => null } as unknown as ReturnType<typeof useStore>;
  return <BotEditorStore value={value}><div className="flex h-dvh overflow-hidden bg-app font-sans text-ink">
    <main data-chat-surface className="min-w-0 flex-1 p-5">
      <h1 className="text-lg font-semibold">设置与右侧详情隔离验证</h1>
      <p className="mt-2 text-[13px] text-ink-secondary">真实组件与状态逻辑；所有内容均为隔离示例。</p>
      <button data-open-settings type="button" className="ui-button mt-5" onClick={() => dispatch({ type: "toggleAppSettings", open: true, section: "about" })}>打开全局设置</button>
      <button data-open-details type="button" className="ui-button mt-5 ms-2" onClick={() => dispatch({ type: "toggleSettings", open: true })}>打开 Bot 详情</button>
      <p className="mt-8 text-ink-secondary">聊天区域</p>
    </main>
    {state.settingsOpen && <BotSettingsDialog bot={state.bots[0]} />}
    {state.appSettingsOpen && <SettingsModal />}
  </div></BotEditorStore>;
}
createRoot(document.getElementById("root")!).render(<Preview />);
