import { createRoot } from "react-dom/client";
import { OperationReceiptCard } from "@/components/OperationReceiptCard";
import { loadLocale } from "@/lib/i18n";
import { profileReceipt } from "@/testing/operation-receipts";
import type { Bot } from "@/state/store";
import "@/styles.css";

const parameters = new URLSearchParams(location.search);
await loadLocale(parameters.get("lang") ?? "zh");
document.documentElement.dataset.skin = parameters.get("skin") ?? "daylight";
const target: Bot = { id: "target", threadId: "main", name: "CODEX监管员", title: "Codex 任务看守", description: "", color: "red",
  notifications: false, unread: false, busy: false, messages: [], approvalMode: "ask", modelSelection: { instanceId: "fixture", model: "fixture" } };
const actor: Bot = { ...target, id: "actor" };
const messages = [profileReceipt("updated", { soul: "Updated role instructions" })];
if (parameters.has("grouped")) messages.push(profileReceipt("second", { name: target.name }));
for (const message of messages) message.card!.profileRequest!.botId = parameters.get("actor") === "other" ? actor.id : target.id;

createRoot(document.getElementById("root")!).render(
  <main className="grid min-h-dvh place-items-center bg-app p-4 font-sans text-ink">
    <OperationReceiptCard messages={messages} bots={[target, actor]} threadId="main" name={parameters.get("actor") === "other" ? actor.name : target.name} />
  </main>,
);
