export type FeedbackProduct = 'onosan_workbench' | 'cmo_workbench' | 'echobuddy' | 'ai_bot';
export type FeedbackMode = 'auto' | 'online' | 'intranet';
export type FeedbackChannel = 'online' | 'welink' | 'unavailable';
export type FeedbackDelivery = {
  mode: FeedbackMode;
  channel: FeedbackChannel;
  company: boolean;
  online: boolean;
  checkedAt?: string;
  receiver: string;
  cliAvailable: boolean;
};
export type FeedbackEvent = { time?: string; stage?: string; status?: string; errorCode?: string; messageId?: string; operationId?: string; toolCallId?: string; tool?: string; selectedItemIds?: string[]; targetId?: string; itemId?: string };
export type FeedbackImageType = 'image/png' | 'image/jpeg' | 'image/webp' | 'image/gif';
export type FeedbackAttachment = { name: string; label: string; type: FeedbackImageType; bytes: number };
export type FeedbackImageUpload = { name: string; source: 'file' | 'paste'; data: Uint8Array };
export type FeedbackImageContent = FeedbackAttachment & { data: Uint8Array };
export interface FeedbackPayload {
  feedbackId: string;
  product: FeedbackProduct;
  appVersion: string;
  description: string;
  diagnostics: { platform: string; arch: string; osVersion: string; electronVersion: string; nodeVersion: string; page: string; events: FeedbackEvent[] };
}
export type FeedbackRecord = {
  payload: FeedbackPayload;
  createdAt: string;
  status: 'local' | 'pending' | 'submitted' | 'failed';
  progress?: 'received' | 'in-progress' | 'waiting-release' | 'resolved' | 'closed';
  fixVersion?: string;
  error?: string;
  attachments?: FeedbackAttachment[];
  images?: { count: number; status: 'pending' | 'submitted' | 'failed' | 'expired'; expiresAt: string };
  handoff?: { state: 'saved' | 'sending' | 'sent' | 'unconfirmed'; receiver: string; packagePath: string; error?: string; sentParts?: number; totalParts?: number };
};
export interface FeedbackBridge {
  prepare(description: string, page: string, images?: FeedbackImageUpload[]): Promise<FeedbackRecord>;
  images(id: string): Promise<FeedbackImageContent[]>;
  list(): Promise<FeedbackRecord[]>;
  delivery(force?: boolean): Promise<FeedbackDelivery>;
  setMode(mode: FeedbackMode): Promise<FeedbackDelivery>;
  send(id: string, channel: FeedbackChannel): Promise<FeedbackRecord>;
  refresh(id: string): Promise<FeedbackRecord>;
  export(id: string): Promise<boolean>;
  copy(id: string): Promise<void>;
  copyWelink(id: string): Promise<{ record: FeedbackRecord; opened: boolean }>;
}

export function feedbackStatus(record: FeedbackRecord): string;
export function redactFeedback(value: string): string;
export function feedbackEvents(events: FeedbackEvent[]): FeedbackEvent[];
export function feedbackSummary(payload: FeedbackPayload, receiver: string, attachments?: readonly { name: string }[]): string;
export function feedbackMessageParts(summary: string): string[];
