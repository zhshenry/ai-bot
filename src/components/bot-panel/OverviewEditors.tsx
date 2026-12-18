import { Sparkles } from "lucide-react";
import { t } from "@/lib/i18n";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { newChatBot } from "@/state/new-chat";
import { currentTaskBot } from "@/state/store";
import { sameFields, useStoreSelector } from "@/state/store-select";
import { approvalModeFor, modelSwitchNeedsAsk } from "../../../shared/approval-mode";
import { REPLY_STYLES } from "../../../shared/reply-style";
import { ApprovalModeSelector } from "../ApprovalModeSelector";
import { useBotApproval } from "../bot-approval";
import { EffortRow, ModelPicker } from "../ModelPicker";
import { REPLY_STYLE_LABELS } from "../bot-settings/ReplyStyleField";
import type { PageContext } from "./pages";
import { AlwaysAllowRow } from "./AlwaysAllowRow";
import { Card, RowIcon, rowCls, RowText } from "./rows";

export function ModelSettings({ bot }: PageContext) {
  const state = useStoreSelector(s => ({ newChat: s.newChat, instances: s.instances }), sameFields);
  const thread = currentTaskBot(newChatBot(bot, state.newChat));
  const owner = useOwnerOrAdmin();
  const driver = (id: string) => state.instances.find(instance => instance.instanceId === id)?.driverKind;
  const setsDefault = owner === true && !modelSwitchNeedsAsk(approvalModeFor(bot), driver(bot.modelSelection.instanceId), driver(thread.modelSelection.instanceId));
  return <Card anchor="model">
    <div className={rowCls}><ModelPicker key={thread.threadId} bot={thread} threadId={thread.threadId} contained label={<RowText title={t("model.simple.model")} />} /></div>
    <EffortRow bot={thread} threadId={thread.threadId} updateBotDefault={setsDefault} compact className={rowCls}
      label={<><RowIcon icon={Sparkles} /><RowText title={t("model.simple.reasoning")} /></>} />
  </Card>;
}

export function ApprovalSettings({ bot, derived }: PageContext) {
  const approval = useBotApproval(bot);
  return <>
    <Card anchor="approval" overflowVisible>
      <div data-panel-approval="" className="p-3.5">
        {approval.choice && <ApprovalModeSelector {...approval.choice} wide menuDirection="down" />}
        {bot.busy && <p role="status" className="mt-2 text-[12px] text-ink-secondary">{t("approvalMode.whileWorking")}</p>}
      </div>
      <AlwaysAllowRow key={bot.id} bot={bot} patch={derived.patch} commands={!!approval.choice?.onManageCommandAllowlist} />
    </Card>
    {approval.dialogs}
  </>;
}

export function ReplySettings({ bot, derived }: PageContext) {
  return <Card>{REPLY_STYLES.map(style => <button key={style} type="button" data-reply-style={style}
    aria-pressed={(bot.replyStyle ?? "default") === style} onClick={() => derived.patch({ replyStyle: style })}
    className="flex w-full items-start gap-3 px-3.5 py-3 text-left hover:bg-ink/[0.03] aria-pressed:bg-ink/[0.04]">
    <span className="min-w-0 flex-1"><span className="block text-[14px] font-medium text-ink">{t(REPLY_STYLE_LABELS[style][0])}</span><span className="mt-1 block text-[13px] text-ink-secondary">{t(REPLY_STYLE_LABELS[style][1])}</span></span>
  </button>)}</Card>;
}
