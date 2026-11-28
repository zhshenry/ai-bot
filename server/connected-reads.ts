// Data shapes retained for saved routine results; no external app connector runs here.
export type ReadApp = "gmail" | "outlook" | "googlecalendar";

export type MailApp = "gmail" | "outlook";

export interface CalendarEvent {
  id: string;
  title: string;
  start: number;
  end: number;
  allDay: boolean;
  /** Google Calendar's Show me as Available: this event does not block time. */
  transparent?: boolean;
  status: "confirmed" | "tentative" | "cancelled";
  selfDeclined: boolean;
  attendees: Array<{ email: string; name?: string; self: boolean; organizer: boolean; response?: string }>;
  seriesId?: string;
  joinUrl?: string;
  location?: string;
  description?: string;
  calendarId?: string;
  ownedCalendar?: boolean;
  iCalUID?: string;
  originalStart?: number;
  organizer?: string;
}

export interface EmailHeader {
  id: string;
  threadId: string;
  at: number;
  from: string;
  subject: string;
  preview: string;
  app?: MailApp;
  /** Outlook's own web address for the message. */
  link?: string;
}

export interface ThreadMessage {
  id: string;
  at: number;
  /** The sender's lower-case address, or "" when the answer named none. */
  from: string;
}

const SIGNED_OUT = /\b(?:unauthori[sz]ed|unauthenticated|invalid[_ ]grant|expired|re-?connect|not connected|no connected account|not active|initiated|initializing|permission denied|forbidden|401|403)\b/i;

export class SourceError extends Error {
  readonly app: ReadApp;
  readonly signedOut: boolean;
  /** The read named one of the app's several connected accounts, so that account is the one to check. */
  readonly severalAccounts: boolean;
  constructor(app: ReadApp, message: string, severalAccounts = false) {
    super(message);
    this.app = app;
    this.signedOut = SIGNED_OUT.test(message);
    this.severalAccounts = severalAccounts;
    this.name = "SourceError";
  }
}

export interface ReadSession {
  events(fromMs: number, toMs: number): Promise<CalendarEvent[]>;
  /** Inbox mail since `sinceMs`, newest first, at most `limit`; `more` when there was more than that. */
  emails(sinceMs: number, limit: number): Promise<{ emails: EmailHeader[]; more: boolean }>;
  /** Null only when Gmail says the message is gone. */
  message(messageId: string): Promise<EmailHeader | null>;
  thread(threadId: string): Promise<ThreadMessage[]>;
  /** The connected Gmail account's own address. */
  address(): Promise<string>;
  /** Outlook's inbox since `sinceMs`, newest first, at most `limit`, without bodies. */
  outlookEmails?(sinceMs: number, limit: number): Promise<EmailHeader[]>;
  /** Null only when Outlook says the message is gone. */
  outlookMessage?(messageId: string): Promise<EmailHeader | null>;
}

export interface ConnectedReads {
  connected(): Promise<Partial<Record<ReadApp, boolean>> | null>;
  /** `botId`: the bot the reads are for, so an account limit of its own picks the account. */
  session(botId?: string): ReadSession;
}
