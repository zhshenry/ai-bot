import type { WelinkCliInstallState } from './welink-cli-install.mjs';

export type FeedbackProduct = 'onosan_workbench' | 'cmo_workbench' | 'echobuddy' | 'ai_bot';
export type FeedbackMode = 'auto' | 'online' | 'intranet';
export type FeedbackChannel = 'online' | 'welink' | 'unavailable';
export type FeedbackLoginState = {
  phase: 'unknown' | 'checking' | 'required' | 'requesting' | 'waiting' | 'scanned' | 'verifying' | 'ready' | 'error' | 'external' | 'cancelled';
  message: string;
  qr?: string;
  url?: string;
};
export type FeedbackDelivery = {
  mode: FeedbackMode;
  channel: FeedbackChannel;
  company: boolean;
  online: boolean;
  checkedAt?: string;
  receiver: string;
  cliAvailable: boolean;
  cliPath?: string;
  cliSelectedPath?: string;
  cliInstall?: WelinkCliInstallState;
  login?: FeedbackLoginState;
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
  diagnostics: { platform: string; arch: string; osVersion: string; electronVersion: string; nodeVersion: string; page: string; events: FeedbackEvent[]; logs?: string };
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
  internalOnly?: boolean;
  handoff?: { fileState?: 'sending' | 'sent' | 'failed' | 'unconfirmed' | 'manual'; state: 'saved' | 'sending' | 'sent' | 'unconfirmed'; receiver: string; packagePath: string; error?: string; sentParts?: number; totalParts?: number };
};
export interface FeedbackBridge {
  prepare(description: string, page: string, images?: FeedbackImageUpload[], options?: { events: FeedbackEvent[]; detailed: boolean; internalOnly?: boolean }): Promise<FeedbackRecord>;
  remove(id: string): Promise<void>;
  clearExpired(): Promise<FeedbackRecord[]>;
  images(id: string): Promise<FeedbackImageContent[]>;
  list(): Promise<FeedbackRecord[]>;
  delete(id: string): Promise<FeedbackRecord[]>;
  delivery(force?: boolean): Promise<FeedbackDelivery>;
  setMode(mode: FeedbackMode): Promise<FeedbackDelivery>;
  chooseCli(): Promise<FeedbackDelivery>;
  resetCli(): Promise<FeedbackDelivery>;
  installCli(): Promise<FeedbackDelivery>;
  checkLogin(): Promise<FeedbackLoginState>;
  login(restart?: boolean): Promise<FeedbackLoginState>;
  cancelLogin(): Promise<FeedbackLoginState>;
  openLoginUrl(): Promise<void>;
  openLoginTerminal(): Promise<FeedbackLoginState>;
  onLoginState(callback: (state: FeedbackLoginState) => void): () => void;
  send(id: string, channel: FeedbackChannel): Promise<FeedbackRecord>;
  refresh(id: string): Promise<FeedbackRecord>;
  export(id: string): Promise<boolean>;
  copy(id: string): Promise<void>;
  copyWelink(id: string): Promise<{ record: FeedbackRecord; opened: boolean }>;
}

export function feedbackStatus(record: FeedbackRecord): string;
export function redactFeedback(value: string): string;
export function feedbackEvents(events: FeedbackEvent[]): FeedbackEvent[];
export function feedbackSummary(payload: FeedbackPayload, receiver: string, attachments?: readonly { name: string }[], autoFile?: boolean): string;
export function feedbackMessageParts(summary: string): string[];
