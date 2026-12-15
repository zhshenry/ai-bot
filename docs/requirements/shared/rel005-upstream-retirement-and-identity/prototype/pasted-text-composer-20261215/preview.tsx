import { useEffect, useState } from "react";
import { createRoot } from "react-dom/client";
import { Composer } from "@/components/Composer";
import { restoreComposerDraft } from "@/lib/drafts";
import { pasteAttachment } from "@/lib/composer-attachments";
import { loadLocale } from "@/lib/i18n";
import { StoreProvider, useStore } from "@/state/store";
import "@/styles.css";

const parameters = new URLSearchParams(location.search);
await loadLocale(parameters.get("lang") ?? "zh");
document.documentElement.dataset.skin = parameters.get("skin") ?? "daylight";
const fixture = await fetch("/__pasted-text-fixture.json").then((response) => response.json());
const botId = parameters.get("bot") ?? fixture.botId;
const sample = [
  "请更新你的角色设定（SOUL），替换原来“先找 Codex 窗口、后台读取窗口内容”的流程。",
  ...Array.from({ length: 11 }, (_, index) => `第 ${index + 2} 行：这是隔离预览中的文本样例，仅用于验证粘贴、展开与排版。`),
  "END_OF_PASTED_BODY",
].join("\n");

function Preview() {
  const { state, dispatch } = useStore();
  const bot = state.bots.find((candidate) => candidate.id === botId);
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!bot || ready) return;
    dispatch({ type: "select", id: bot.id });
    restoreComposerDraft(`bot:${bot.id}:${bot.threadId}`, {
      text: "", attachments: parameters.get("mode") === "empty" ? [] : [pasteAttachment(sample)],
    });
    setReady(true);
  }, [bot, dispatch, ready]);
  return <main className="flex h-dvh items-center overflow-hidden bg-app px-8 font-sans text-ink max-md:px-0">
    {bot && ready && <section data-fixture-ready className="w-full translate-y-2"><Composer bot={bot} /></section>}
    <output hidden data-fixture-messages>{JSON.stringify(bot?.messages ?? [])}</output>
  </main>;
}

createRoot(document.getElementById("root")!).render(<StoreProvider><Preview /></StoreProvider>);
