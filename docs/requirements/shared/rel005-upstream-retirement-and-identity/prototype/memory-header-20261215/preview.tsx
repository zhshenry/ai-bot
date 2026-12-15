import { useEffect } from "react";
import { createRoot } from "react-dom/client";
import { BotSettingsDialog } from "@/components/BotSettingsDialog";
import { loadLocale } from "@/lib/i18n";
import { StoreProvider, useStore } from "@/state/store";
import "@/styles.css";

const parameters = new URLSearchParams(location.search);
await loadLocale(parameters.get("lang") ?? "zh");
document.documentElement.dataset.skin = parameters.get("skin") ?? "daylight";
const { botId } = await fetch("/__memory-header-fixture.json").then((response) => response.json());

function Preview() {
  const { state, dispatch } = useStore();
  const bot = state.bots.find((candidate) => candidate.id === botId);
  useEffect(() => {
    if (bot) dispatch({ type: "toggleSettings", open: true, botId: bot.id });
  }, [bot?.id, dispatch]);
  return <main className="flex h-dvh overflow-hidden bg-app text-ink">
    <section className="min-w-0 flex-1 p-6"><h1 className="text-base font-medium">记忆标题区隔离验证</h1></section>
    {bot && state.settingsOpen && <BotSettingsDialog bot={bot} />}
  </main>;
}

createRoot(document.getElementById("root")!).render(<StoreProvider><Preview /></StoreProvider>);
