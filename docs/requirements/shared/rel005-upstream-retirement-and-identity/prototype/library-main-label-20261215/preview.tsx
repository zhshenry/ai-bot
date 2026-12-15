import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BotAvatar } from "@/components/Avatar";
import { LibraryTab } from "@/components/bot-panel/LibraryTab";
import { loadLocale } from "@/lib/i18n";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot } from "@/state/store";
import "@/styles.css";

const parameters = new URLSearchParams(location.search);
await loadLocale(parameters.get("lang") ?? "zh");
document.documentElement.dataset.skin = parameters.get("skin") ?? "daylight";
const bot: Bot = {
  id: "daily", name: "WB打卡鸡", title: "WorkBuddy 打卡看守", description: "", color: "orange",
  threadId: "daily-main", mainThreadId: "daily-main", notifications: false, unread: false, messages: [],
  modelSelection: { instanceId: "fixture", model: "fixture" },
  tasks: [{ threadId: "daily-main", title: "签到聊天", createdAt: 1 }, { threadId: "daily-history", title: "历史执行记录", createdAt: 2, archivedAt: 3 }],
};
function Preview() {
  const [state, setState] = useState<AppState>({ ...initialState, connected: true, selectedId: bot.id, bots: [bot] });
  const dispatch = (action: Action) => setState(current => reducer(current, action));
  return <BotEditorStore value={{ state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }}>
    <main className="min-h-dvh bg-app text-ink">
      <section className="mx-auto min-h-dvh w-full max-w-[380px] border-x border-hairline/40 bg-panel px-4 py-6" aria-label="资料库隔离验收">
        <header className="mb-9 flex flex-col items-center gap-2"><BotAvatar bot={bot} size={64} animated={false} /><h1 className="text-xl font-semibold">{bot.name}</h1><p className="text-sm text-ink-secondary">{bot.title}</p></header>
        <LibraryTab bot={bot} onOpen={() => {}} />
      </section>
    </main>
  </BotEditorStore>;
}
createRoot(document.getElementById("root")!).render(<Preview />);
