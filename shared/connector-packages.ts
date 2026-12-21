export const publicConnectorIds = [
  "github", "tmeet", "gmail", "mcd", "luckin", "amap", "amap-ride", "didi", "email",
  "feishu", "weixin", "qq", "workbuddy-desktop", "trae-cn-desktop", "qoder-cn-desktop",
  "codeai-desktop", "officeace-desktop", "claude", "claude-desktop", "codex", "codex-desktop",
  "grok", "cursor-desktop", "pi", "deepseek", "deepseek-desktop", "hermes",
] as const;
export type PublicConnectorId = typeof publicConnectorIds[number];

export function isPublicConnectorId(value: string): value is PublicConnectorId {
  return publicConnectorIds.some(id => id === value);
}

export interface ConnectorPackageStatus {
  configured: boolean;
  installed?: { version: string; enabled: boolean; revoked: boolean };
  available?: { version: string; changes: string; bytes: number };
  progress?: { received: number; total: number };
  offline?: boolean;
  removed?: boolean;
  missingDependency?: boolean;
  affected?: { bots: number; tasks: number };
}

export interface ConnectorPlan {
  token: string;
  source: string;
  version: string;
  bytes: number;
  changes: string;
  permissions: string[];
  addedPermissions: string[];
  dependencies: { name: string; version: string; bytes: number; reused: boolean; source: string }[];
}
