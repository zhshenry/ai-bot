import { useState } from "react";
import { createRoot } from "react-dom/client";
import { BotEditorStore, initialState, type Action, type Bot, type useStore } from "@/state/store";
import { communicationDraft } from "@/lib/communication-card-data";
import { loadLocale } from "@/lib/i18n";
import { mailQueryExample, communicationQueries, communicationHistory, communicationRecord, communicationRequest } from "@/testing/communication-cards";
import { pendingApprovals } from "@/components/PendingApproval";
import { WeLinkDraftCard, WeLinkReceivedCards } from "@/components/WeLinkCommunication";
import "@/styles.css";

const parameters = new URLSearchParams(location.search);
await loadLocale(parameters.get("lang") ?? "zh");
document.documentElement.dataset.skin = parameters.get("skin") ?? "daylight";
const actions: Array<Record<string, unknown>> = [];
Object.assign(window, { communicationPreviewActions: actions });
const bot = { id: "fixture-bot", name: "Office Bot", threadId: "fixture-thread", color: "red", messages: [], tasks: [] } as unknown as Bot;

function Preview() {
  const [drafts, setDrafts] = useState(() => [communicationRequest("message"), communicationRequest("mail")].map(row => {
    if (row.id === "draft-message" && parameters.has("send") && row.card) row.card.requestId = "wim-fixture";
    if (row.id === "draft-mail" && !parameters.has("recipients")) { const input = JSON.parse(row.card!.subtitle); delete input.cc; delete input.bcc; row.card!.subtitle = JSON.stringify(input); }
    return row;
  }));
  const received = [communicationRecord("message"), communicationRecord("mail")];
  if (parameters.has("long")) for (const row of received) {
    const output = JSON.parse(row.tool!.output!); output.text = "请核对项目字段与评审意见。".repeat(220); output.nextOffset = 3000;
    if (output.attachments) output.attachments[0].name = "项目评审意见及字段确认".repeat(8) + ".pdf";
    row.tool!.output = JSON.stringify(output);
  }
  if (parameters.has("clipped")) { received[1].tool!.output = "clipped"; received[1].tool!.clipped = true; }
  if (parameters.has("directory")) {
    received[0].tool!.input = JSON.stringify({ name: "welink_welink_read", arguments: JSON.parse(received[0].tool!.input!) }); received[0].tool!.name = "call_tool";
    received[1].tool!.name = "welink_welink_mail_get_message";
  }
  const dispatch = (action: Action) => {
    if (action.type !== "decideRequest") return;
    actions.push({ type: action.type, requestId: action.requestId, behavior: action.behavior, threadId: action.threadId });
    if (parameters.has("error")) { action.onError?.("隔离测试：连接已变化，请重新确认。"); return; }
    setDrafts(rows => rows.map(row => row.card?.requestId === action.requestId ? { ...row, card: { ...row.card, answered: action.behavior } } : row));
  };
  const value = { state: { ...initialState, bots: [bot] }, dispatch } as unknown as ReturnType<typeof useStore>;
  if (parameters.has("thread") || parameters.has("multi") || parameters.has("mailThread") || parameters.has("mailList")) {
    const single = parameters.has("thread");
    const queries = parameters.has("mailList") ? mailQueryExample() : single ? [communicationHistory()] : communicationQueries(parameters.has("mailThread"));
    const draft = drafts[0];
    const reply = { ...draft, card: { ...draft.card!, subtitle: JSON.stringify({ service: "im", subcommand: "send-to-user",
      args: ["--receiver", "li.ming", "--text", "可以，就定明天下午 3 点，302 会议室。麻烦你更新一下会议邀请，谢谢！"] }) } };
    return <BotEditorStore value={value}><main className="min-h-dvh bg-app font-sans text-ink" style={{ padding: 15 }}>
      <div style={{ maxWidth: 560, margin: "0 auto", display: "flex", flexDirection: "column", gap: 12 }}>
        <WeLinkReceivedCards message={queries[0]} queries={queries} threadId="fixture-thread" />
        {single && <WeLinkDraftCard message={reply} draft={communicationDraft(reply)!} pending={pendingApprovals([reply])[0]}
          bot={bot} threadId="fixture-thread" onCancelTurn={() => actions.push({ type: "interrupt" })} />}
      </div>
    </main></BotEditorStore>;
  }
  const cells = [
    { label: "发送消息", message: drafts[0], kind: "draft" }, { label: "收到消息", message: received[0], kind: "received" },
    { label: "发送邮件", message: drafts[1], kind: "draft" }, { label: "收到邮件", message: received[1], kind: "received" },
  ];
  return <BotEditorStore value={value}><main className="min-h-dvh bg-app font-sans text-ink" style={{ padding: "28px 20px 40px" }}>
    <header style={{ textAlign: "center", marginBottom: 32 }}><h1 style={{ fontSize: 24, fontWeight: 650, lineHeight: "34px" }}>通信卡片 · 实际组件预览</h1><p className="text-ink-secondary" style={{ fontSize: 14, marginTop: 6 }}>隔离示例 · 未连接真实邮箱或 WeLink 账号</p></header>
    <div style={{ maxWidth: 1160, margin: "0 auto", display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(min(100%, 440px), 1fr))", alignItems: "start", gap: "28px 40px" }}>
      {cells.map(cell => <div key={cell.label} style={{ minWidth: 0 }}><h2 className="text-ink-secondary" style={{ margin: "0 10px 12px", fontSize: 14, fontWeight: 600 }}>{cell.label}</h2>
        {cell.kind === "draft" ? <WeLinkDraftCard key={cell.message.id} message={cell.message} draft={communicationDraft(cell.message)!} pending={pendingApprovals([cell.message])[0]} bot={bot} threadId="fixture-thread" onCancelTurn={() => actions.push({ type: "interrupt" })} />
          : <WeLinkReceivedCards message={cell.message} threadId="fixture-thread" />}
      </div>)}
    </div>
  </main></BotEditorStore>;
}
createRoot(document.getElementById("root")!).render(<Preview />);
