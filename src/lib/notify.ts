import type { Notification } from "../../shared/notification";
import { plainPreviewText } from "../../shared/plain-preview";
import { finishedNotificationsEnabled, notificationSoundsEnabled } from "./notification-preferences";

export type NotifyFrame = Notification;

export type NotificationTarget = Pick<NotifyFrame, "botId" | "threadId"> & { approvalMessageId?: string; approvalInbox?: boolean };

/** On a team's page in the desktop app, its name: notifications then say which place they come from ("Acme · Scout"). */
let placeName: string | null = null;
export function setNotificationPlace(name: string | null) {
  placeName = name;
}

/** Call from the click: browsers may reject a permission request made later from an SSE frame. Resolves to the permission now in force. */
export async function requestNotificationPermission(): Promise<NotificationPermission | null> {
  if (typeof Notification === "undefined") return null;
  try {
    return Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
  } catch {
    return Notification.permission;
  }
}

export interface NotificationBotIdentity {
  id: string;
  avatarUrl?: string | null;
}

export function buildNotificationOptions(bot: NotificationBotIdentity): NotificationOptions {
  return { tag: `ai-bot:${bot.id}`, icon: bot.avatarUrl ?? undefined };
}

export function showNotification(
  frame: NotifyFrame,
  onOpen: (target: NotificationTarget) => void,
  avatarUrl?: string | null,
  visibleThreadId?: string | null,
  approval?: Pick<NotificationTarget, "approvalMessageId" | "approvalInbox">,
) {
  if (typeof Notification === "undefined") return;
  if (frame.kind === "done" && !finishedNotificationsEnabled()) return;
  const spend = frame.kind === "spend";
  if (!spend && document.hasFocus() && visibleThreadId === frame.threadId) return;
  if (Notification.permission !== "granted") return;

  const title = placeName ? `${placeName} · ${frame.title}` : frame.title;
  // Entries saved before the harness spoke plain text still carry Markdown.
  const body = plainPreviewText(frame.body);
  const options: NotificationOptions = {
    body,
    ...buildNotificationOptions({ id: frame.botId, avatarUrl }),
    ...(spend ? { tag: "ai-bot:spend", icon: undefined } : {}),
    ...(notificationSoundsEnabled() ? {} : { silent: true }),
  };
  if (approval) options.tag = "ai-bot:approval";
  const target = { botId: frame.botId, threadId: frame.threadId, ...approval };
  let page: InstanceType<typeof Notification> | undefined;
  let dismissed = false;
  const shownByPage = () => {
    if (dismissed) return;
    page = new Notification(title, options);
    page.onclick = () => {
      window.focus();
      onOpen(target);
    };
  };
  const desktop = window.ogb?.desktopNotifications;
  if (!desktop) shownByPage();
  else void desktop.show({
    title, body, tag: options.tag, silent: options.silent === true, picture: options.icon, ...target,
  }).then((shown) => { if (!shown) shownByPage(); }, shownByPage);
  if (approval) return () => {
    dismissed = true;
    page?.close();
    desktop?.closeApproval?.();
  };
}
