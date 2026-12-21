import type { CliInstallState } from "./welink-cli-install.mjs";

export const CODEHUB_SITES = ["codehub-g.huawei.com", "open.codehub.huawei.com"] as const;
export type CodeHubSite = string;
export const CODEHUB_USERNAME = /^[A-Za-z0-9][A-Za-z0-9._@-]{0,127}$/;
export const codeHubNeedsLogin = (code?: string) => !!code && ["login", "login_expired", "mfa_required", "auth_failed", "login_failed"].includes(code);

export function isCodeHubSite(site: string) {
  if (site.length > 253 || !site.endsWith(".huawei.com")) return false;
  const labels = site.split(".");
  return labels.every(label => /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(label))
    && labels.some(label => /^codehub(?:-.+)?$/.test(label));
}

export const codeHubLinks = (text: string) => text.match(/https?:\/\/[^\s<>"，。！？）)\]]+/gi) ?? [];
export const codeHubQuery = (text: string) => /^\s*\/?codehub(?:\s|[：:]|$)/i.test(text) ||
  codeHubLinks(text).some(url => isCodeHubSite(url.split("/")[2]!.toLowerCase()));

export function codeHubAddress(input: string) {
  const url = input.trim();
  const match = /^(?:https:\/\/)?([a-z0-9.-]+)(\/[^\s?#\\]*)?(?:[?#]\S*)?$/i.exec(url);
  if (!match || !isCodeHubSite(match[1]!.toLowerCase())) return;
  const site = match[1]!.toLowerCase();
  if (!match[2] || match[2] === "/") return { site, url };
  if (!/^https:\/\//i.test(url)) return;
  const parts = match[2].slice(1).split("/");
  if (parts.at(-1) === "") parts.pop();
  if (parts.some(part => !/^[\w.-]+$/.test(part) || part === ".." || part === ".")) return;
  const index = parts.findIndex((part, i) => i >= 2 && /^(merge[_-]?requests?|issues?|files|tree|blob|commits|branches|tags)$/i.test(part));
  const name = (index < 0 ? parts : parts.slice(0, index)).filter((part, i) => !(i === index - 1 && part === "-")).join("/").replace(/\.git$/, "");
  if (!name.includes("/") || name.endsWith("/")) return;
  const kind = index < 0 ? "" : parts[index]!.toLowerCase();
  const number = parts[index + 1];
  if (/^(merge|issue)/.test(kind) && !/^[1-9]\d{0,9}$/.test(number ?? "")) return;
  return { site, name, url, mr: kind.startsWith("merge") ? number : undefined, issue: kind.startsWith("issue") ? number : undefined };
}

export interface CodeHubGrant { bot: string; model: string; origin: string; key: string }
export interface CodeHubSiteStatus {
  site: CodeHubSite;
  connected: boolean;
  account?: string;
  problem?: string;
  cliVersion?: string;
  projects: string[];
  grants: CodeHubGrant[];
}
export interface CodeHubCandidate { site: CodeHubSite; source: "cli" | "git" }
export interface CodeHubStatus {
  supported: boolean;
  connected: boolean;
  configured: boolean;
  sites: CodeHubSiteStatus[];
  discovered?: CodeHubCandidate[];
  executable?: string;
  version?: string;
  cliInstall?: CliInstallState;
  managed?: boolean;
  revision: string;
  choices: CodeHubGrant[];
}
export interface CodeHubReport { text: string; source: string; version?: string; files?: number; notes?: number; partial: boolean; changed?: boolean }
