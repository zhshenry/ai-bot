

import type { AppConfig } from "../config.ts";
import { deciderCredential, type ServiceCredential } from "../included-services.ts";

export interface HelperAccount extends ServiceCredential { provider: "jev" }

export function jevAccount(cfg: AppConfig, draft?: string): HelperAccount | null {
  const own = draft?.trim() || cfg.decider?.key?.trim();
  if (!own) return null;
  const credential = deciderCredential(own, cfg.decider?.baseUrl);
  return credential ? { ...credential, provider: "jev" } : null;
}

export function helpersOn(cfg: AppConfig, account: HelperAccount | null): boolean {
  return Boolean(account && cfg.decider?.provider !== "off" && cfg.decider?.enabled === true);
}
