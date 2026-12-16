import type { CliInstallState } from "./welink-cli-install.mjs";

export const CODEHUB_SITES = ["codehub-g.huawei.com", "open.codehub.huawei.com"] as const;
export type CodeHubSite = typeof CODEHUB_SITES[number];
export const codeHubQuery = (text: string) => /^\s*\/?codehub(?:\s|[：:]|$)/i.test(text) || /https:\/\/(?:codehub-g|open\.codehub)\.huawei\.com\//i.test(text);
export interface CodeHubGrant { bot: string; model: string; origin: string; key: string }
export interface CodeHubStatus {
  supported: boolean;
  connected: boolean;
  configured: boolean;
  site: CodeHubSite;
  account?: string;
  executable?: string;
  version?: string;
  cliInstall?: CliInstallState;
  managed?: boolean;
  problem?: string;
  revision: string;
  projects: string[];
  grants: CodeHubGrant[];
  choices: CodeHubGrant[];
}
export interface CodeHubReport { text: string; source: string; version?: string; files?: number; notes?: number; partial: boolean; changed?: boolean }
