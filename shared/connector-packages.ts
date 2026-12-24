export const legacyPublicConnectorIds = [
  "github", "tmeet", "gmail", "mcd", "luckin", "amap", "amap-ride", "didi", "email",
  "feishu", "weixin", "qq", "workbuddy-desktop", "trae-cn-desktop", "qoder-cn-desktop",
  "codeai-desktop", "officeace-desktop", "claude", "claude-desktop", "codex", "codex-desktop",
  "grok", "cursor-desktop", "pi", "deepseek", "deepseek-desktop", "hermes",
] as const;
export const publicConnectorIds = [
  ...legacyPublicConnectorIds, "trae-cn", "qoder-cn", "workbuddy-code",
] as const;
export type PublicConnectorId = typeof publicConnectorIds[number];

export function isPublicConnectorId(value: string): value is PublicConnectorId {
  return publicConnectorIds.some(id => id === value);
}

export const enterpriseConnectorIds = ["codehub", "welink", "weclaw"] as const;
export type EnterpriseConnectorId = typeof enterpriseConnectorIds[number];
export const connectorIds = [...publicConnectorIds, ...enterpriseConnectorIds] as const;
export type ConnectorId = typeof connectorIds[number];

export function isEnterpriseConnectorId(value: string): value is EnterpriseConnectorId {
  return enterpriseConnectorIds.some(id => id === value);
}

export function isConnectorId(value: string): value is ConnectorId {
  return isPublicConnectorId(value) || isEnterpriseConnectorId(value);
}

export const connectorProblems = ["timeout", "proxyAuth", "proxy", "certificate", "signature", "integrity", "companyNetwork", "inUse",
  "gateway", "catalog", "catalogRollback", "catalogExpired", "openxOffline", "openxHttp", "dns"] as const;
export type ConnectorProblem = typeof connectorProblems[number];

export interface ConnectorPackageStatus {
  configured: boolean;
  /** This source is executing work. Installation is deferred until it becomes idle. */
  inUse?: boolean;
  installed?: { version: string; enabled: boolean; revoked: boolean };
  available?: { version: string; changes: string; bytes: number };
  /** Last verified offline catalog version, never an installation offer. */
  cachedVersion?: string;
  progress?: { received: number; total: number };
  offline?: boolean;
  problem?: ConnectorProblem;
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
