import { useState } from "react";
import { createRoot } from "react-dom/client";
import { Sidebar } from "@/components/Sidebar";
import { CommandPalette, openCommandPalette } from "@/components/CommandPalette";
import { BotAvatar } from "@/components/Avatar";
import { BotEditorStore, initialState, reducer, type Action, type AppState, type Bot } from "@/state/store";
import { loadLocale } from "@/lib/i18n";
import { setSidebarDensity } from "@/lib/sidebar-preferences";
import "@/styles.css";

const parameters = new URLSearchParams(location.search);
await loadLocale(parameters.get("language") ?? "zh");
document.documentElement.dataset.skin = parameters.get("skin") ?? "daylight";
setSidebarDensity(parameters.get("rail") ? "icons" : "comfortable");
const makeBot = (id: string, name: string, extra: Partial<Bot> = {}): Bot => ({
  id, name, threadId: `${id}-chat`, title: "", description: "", color: "blue", unread: false, busy: false,
  notifications: false, messages: [], modelSelection: { instanceId: "fixture", model: "fixture" }, ...extra,
});
const bots = [
  makeBot("primary", "AI Bot", { chiefOfStaff: true, title: "你的常用助手" }),
  makeBot("advisor", "母鸡BOT", { section: "参谋室", title: "日常协调与任务跟进", color: "red", mascotBody: "ono-drop" }),
  makeBot("daily", "WB打卡鸡", { section: "每日打卡", title: "每日签到与记录", color: "orange" }),
  makeBot("developer", "CODEX监管员", { section: "开发团队", title: "研发进度与验证" }),
];
if (parameters.has("many")) for (let index = 0; index < 28; index++) bots.push(makeBot(`extra-${index}`, `用于验证长列表的测试助手 ${index + 1}`, { section: "开发团队", title: "这是一段用于验证窄窗省略和横向溢出的较长说明文字" }));
const actions: Action[] = [];

function Preview() {
  const [state, setState] = useState<AppState>({ ...initialState, connected: true, bots, selectedId: "primary", sections: ["参谋室", "每日打卡", "开发团队"], groups: [{ id: "review", threadId: "review-chat", name: "设计评审群", memberIds: ["advisor", "developer"], defaultResponder: { kind: "everyone" }, bulletin: "", unread: false, createdAt: 1, messages: [] }] });
  const current = state.bots.find(bot => bot.id === state.selectedId) ?? bots[0]!;
  const dispatch = (action: Action) => { actions.push(action); setState(value => reducer(value, action)); };
  return <BotEditorStore value={{ state, dispatch, flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} }}>
    <div className="flex h-dvh w-full overflow-hidden bg-app text-ink">
      <Sidebar open={false} onClose={() => {}} />
      <main className="flex min-w-0 flex-1 flex-col bg-panel" data-fixture-main data-selected-id={state.selectedId}>
        <header className="flex h-[72px] shrink-0 items-center gap-3 border-b border-hairline/40 px-7"><BotAvatar bot={current} size={36} animated={false} /><span className="font-semibold">{state.groups.find(group => group.id === state.selectedId)?.name ?? current.name}</span>
          <button className="ml-auto rounded-full px-3 py-1 text-[12px] text-ink-secondary" data-fixture-status onClick={() => setTimeout(() => setState(value => ({ ...value, bots: value.bots.map(bot => ({ ...bot, busy: true, unread: true, activity: "working" })) })), 2000)}>模拟状态更新</button>
        </header>
        <div className="min-h-0 flex-1 overflow-auto p-8">
          <p className="mb-6 text-center text-[12px] text-ink-secondary">今天 10:24</p>
          <div className="flex items-start gap-3"><BotAvatar bot={current} size={32} animated={false} /><p className="max-w-[600px] rounded-2xl bg-raised px-4 py-3 text-[15px] leading-7">好的，关于本周的研发进展，我为你整理了当前的关键状态。</p></div>
          <output className="mt-8 block text-[13px] text-ink-secondary" aria-label="当前消息定位">{state.focusMessage ? `${state.focusMessage.threadId} / ${state.focusMessage.messageId}` : ""}</output>
        </div>
        <footer className="mx-5 mb-5 flex items-center gap-3 rounded-full border border-hairline bg-card px-5 py-3 shadow-sm"><button type="button" className="text-[12px] text-ink-secondary" onClick={openCommandPalette} data-fixture-search>搜索</button><textarea aria-label="聊天草稿" defaultValue="保留的聊天草稿" rows={1} className="min-w-0 flex-1 resize-none bg-transparent text-[15px] outline-none" /><span className="text-[11px] text-ink-tertiary">隔离数据</span></footer>
      </main>
    </div>
    <CommandPalette />
  </BotEditorStore>;
}
createRoot(document.getElementById("root")!).render(<Preview />);
