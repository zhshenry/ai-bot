export interface DesktopNotificationTarget {
  botId: string;
  threadId: string;
  approvalMessageId?: string;
  approvalInbox?: boolean;
}

export interface DesktopNotificationNote extends DesktopNotificationTarget {
  title: string;
  body: string;
  tag?: string;
  silent?: boolean;
  /** The bot's picture, on the page's own origin. */
  picture?: string;
}

export interface DesktopNotificationsBridge {
  /** Resolves false when main shows nothing (no system support, or not this window's page): the page shows its own. */
  show(note: DesktopNotificationNote): Promise<boolean>;
  closeApproval?(): void;
  /** A click on one of them brought this page up: open that thread. */
  onOpen(cb: (target: DesktopNotificationTarget) => void): () => void;
}
