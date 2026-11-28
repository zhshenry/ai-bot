export type CredentialRecoveryKind = "personal" | "team" | "member";

/** The authenticated caller's recovery choices; values and other members' identities are never returned. */
export interface CredentialRecoveryStatus {
  scopes: CredentialRecoveryKind[];
  busy?: boolean;
  pendingRestore?: boolean;
  canRestart: boolean;
  rollback: Partial<Record<CredentialRecoveryKind, boolean>>;
}

/** Metadata only, after password verification and binding the archive to the current team/member. */
export interface CredentialRecoveryPreview {
  files: string[];
  conflicts: string[];
  restartRequired: boolean;
  revision: string;
  providers?: string[];
  modelConnections?: string[];
  mcpServers?: string[];
  credentials?: number;
}
