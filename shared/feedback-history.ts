/** Read-only receipt metadata stored on existing conversation messages. */
export interface BugReportStatus {
  id: string;
  status: "received" | "fixed";
  fixedIn?: string;
  running?: true;
}

export interface BugReportField {
  bugReport?: BugReportStatus;
}

