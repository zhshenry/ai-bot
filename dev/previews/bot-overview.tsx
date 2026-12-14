import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BotSettingsDialog } from "../../src/components/BotSettingsDialog";
import { StoreProvider, useStore } from "../../src/state/store";
import { loadLocale } from "../../src/lib/i18n";
import { applySkin } from "../../src/lib/skins";
import "../../src/styles.css";

await loadLocale("zh");
applySkin("daylight");

function Preview() {
  const { state, dispatch } = useStore();
  const bot = state.bots.find(candidate => candidate.name === "CODEX监管员") ?? state.bots[0];
  useEffect(() => {
    if (bot) dispatch({ type: "toggleSettings", open: true, botId: bot.id });
  }, [bot?.id, dispatch]);
  return <main className="flex h-dvh overflow-hidden bg-app text-ink">
    <section className="min-w-0 flex-1 p-6">
      <h1 className="text-lg font-medium">Bot 概览隔离预览</h1>
      <button type="button" className="mt-4 rounded-lg bg-control px-4 py-2" onClick={() => dispatch({ type: "toggleSettings", open: true, botId: bot?.id })}>打开设置</button>
    </section>
    {state.settingsOpen && bot && <BotSettingsDialog key={bot.id} bot={bot} />}
  </main>;
}

const root = createRoot(document.getElementById("root")!);
root.render(<StoreProvider><Preview /></StoreProvider>);
if (import.meta.hot) import.meta.hot.dispose(() => root.unmount());
