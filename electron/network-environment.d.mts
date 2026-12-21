export type NetworkEnvironmentKind = "intranet" | "public" | "unknown";

/** W3 or iData reachability and the independent public health check. Grants no remote-access permission. */
export interface NetworkEnvironment {
  kind: NetworkEnvironmentKind;
  company: boolean;
  online: boolean;
  checkedAt: number;
}

export declare const COMPANY_PROBE: string;
export declare const PUBLIC_PROBE: string;
export declare function createNetworkEnvironment(options?: {
  companyOnly?: boolean;
  request?: typeof fetch;
  interfaces?: typeof import("node:os").networkInterfaces;
  runPing?: (command: string, args: string[], options: { windowsHide: boolean; timeout: number }) => Promise<{ stdout: string }>;
  networkKey?: () => string;
  clock?: () => number;
}): { read(force?: boolean): Promise<NetworkEnvironment> };
