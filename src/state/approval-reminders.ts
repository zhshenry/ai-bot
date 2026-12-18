import type { InboxRow, InboxView } from "../../shared/inbox";
import { personWait } from "../../shared/person-wait";
import { t } from "@/lib/i18n";
import { showNotification, type NotificationTarget } from "@/lib/notify";
import { currentInbox, refreshInbox, openInbox, closeInbox } from "./inbox";
import type { Action, AppState } from "./store";
import { openThread } from "./thread-navigation";

export function pendingApproval(row: InboxRow) {
  return row.tab === "needs-you" && row.kind === "ask" && row.origin && !row.card?.stopped &&
    row.card?.requestType !== "question" && personWait({ id: row.id, at: row.at, kind: "options", card: row.card })?.kind === "approval";
}

export function approvalRows(view: InboxView | null) {
  return view && !view.threadId ? view.rows.filter(pendingApproval) : [];
}

export async function showIncomingNotification(...args: Parameters<typeof showNotification>) {
  const [frame, onOpen, avatar, visible] = args;
  if (frame.kind !== "approval" || currentInbox()?.threadId) return showNotification(...args);
  await refreshInbox();
  if (approvalRows(currentInbox()).some(row => row.origin?.threadId === frame.threadId)) return;
  showNotification({ ...frame, body: t("approval.reminder.private") }, onOpen, avatar, visible);
}

export function openReminder(target: NotificationTarget, state: AppState, dispatch: (action: Action) => void, threads: boolean) {
  if (state.appSettingsOpen) dispatch({ type: "toggleAppSettings", open: false });
  if (state.pluginsOpen) dispatch({ type: "togglePlugins", open: false });
  if (target.approvalInbox) { openInbox(); return; }
  closeInbox();
  if (openThread(dispatch, target, state, threads) && target.approvalMessageId) {
    dispatch({ type: "focusMessage", threadId: target.threadId, messageId: target.approvalMessageId });
  }
}
