export type NetworkEnvironmentKind = "intranet" | "public" | "unknown";

/** Confirmed reachability of the company release API and public health endpoint; not a remote-access permission. */
export interface NetworkEnvironment {
  kind: NetworkEnvironmentKind;
  company: boolean;
  online: boolean;
  checkedAt: number;
}

export declare const COMPANY_PROBE: string;
export declare const PUBLIC_PROBE: string;
export declare function createNetworkEnvironment(options?: {
  request?: typeof fetch;
  networkKey?: () => string;
  clock?: () => number;
}): { read(force?: boolean): Promise<NetworkEnvironment> };
