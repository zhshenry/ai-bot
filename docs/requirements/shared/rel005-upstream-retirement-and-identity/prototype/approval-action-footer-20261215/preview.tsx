import { useState, type ContextType } from "react";
import { createRoot } from "react-dom/client";
import { initialState, StoreContext, type Bot, type Message } from "@/state/store";
import { loadLocale } from "@/lib/i18n";
import { optionsCardRow } from "@/components/OptionsCardRow";
import { ToolApprovalCard } from "@/components/ToolApprovalCard";
import { toolApproval } from "@/testing/tool-approvals";
import "@/styles.css";

const parameters = new URLSearchParams(location.search);
await loadLocale(parameters.get("lang") ?? "zh");
document.documentElement.dataset.skin = parameters.get("skin") ?? "daylight";
const user: Message = { id: "fixture-user", role: "user", kind: "text", at: 1, text: "查看当前 Codex 对话情况" };
const grant = toolApproval("fixture-grant", { answered: undefined, yourComputer: { files: true } });
grant.parentId = user.id;
grant.requestMessageId = user.id;
const bot = { id: "fixture-bot", threadId: "fixture-thread", name: "CODEX监管员", color: "red", messages: [], tasks: [], notifications: true, unread: false, title: "", description: "", modelSelection: { instanceId: "fixture", model: "fixture" } } as Bot;

function Preview() {
  const [message, setMessage] = useState(grant);
  const [actions, setActions] = useState<object[]>([]);
  const transcript = [user, message];
  const value: NonNullable<ContextType<typeof StoreContext>> = { state: { ...initialState, bots: [{ ...bot, messages: transcript }] },
    dispatch: (action) => {
      setActions((previous) => [...previous, action]);
      if (action.type === "decideRequest") setMessage((current) => ({ ...current, card: { ...current.card!, answered: action.behavior } }));
      if (action.type === "interrupt") setMessage((current) => ({ ...current, card: { ...current.card!, stopped: true } }));
    },
    flushBotPatches: async () => null, refreshInstances: async () => {}, refreshModels: async () => {} };
  return <StoreContext.Provider value={value}>
    <main className="flex min-h-dvh items-start justify-center bg-app p-4 pt-8 font-sans text-ink sm:items-center sm:p-6">
      {parameters.has("records") ? <ToolApprovalCard bot={bot} messages={[
        toolApproval("past-grant", { yourComputer: { files: true } }),
        toolApproval("past-tool", { tool: "computer_read_file", subtitle: '{"path":"C:\\Fixture\\notes.txt"}' }),
      ]} /> : optionsCardRow({ message, transcript, botId: bot.id, botName: bot.name, threadId: bot.threadId, asker: bot })}
      <output data-fixture-actions="" className="sr-only">{JSON.stringify(actions)}</output>
    </main>
  </StoreContext.Provider>;
}
createRoot(document.getElementById("root")!).render(<Preview />);
