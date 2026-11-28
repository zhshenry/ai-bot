export type FolderAccessMode = "read" | "write";

/** A local folder grant belongs to one bot. Write also allows reading. */
export interface FolderAccessGrant {
  id: string;
  path: string;
  access: FolderAccessMode;
  createdAt: number;
}

/** Server-created request: chat text and automatic approvals never create a grant. */
export interface FolderAccessRequest {
  botId: string;
  botName: string;
  threadId: string;
  requestId: string;
  path?: string;
  access: FolderAccessMode;
  reason: string;
  identity?: { dev: string; ino: string };
  result?: "allowed" | "denied";
  resumed?: boolean;
}

export interface FolderAccessResponse {
  workspace: string;
  grants: FolderAccessGrant[];
}
