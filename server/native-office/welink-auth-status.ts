import { stripVTControlCharacters } from "node:util";
import type { NativeOfficeAuth } from "../../shared/native-office.ts";

export interface PlatformAuth { account?: string; state: NativeOfficeAuth["state"] | "refreshable"; remaining?: number }

export function parseWelinkAuth(raw: string): PlatformAuth {
  const text = stripVTControlCharacters(raw);
  if (/cannot connect to WeLink PC|未连接 WeLink PC/i.test(text)) return { state: "client-closed" };
  const account = text.match(/^[ \t]*UID:[ \t]*([a-z0-9]+)[ \t]*\r?$/im)?.[1]?.toLowerCase();
  const token = text.match(/^[ \t]*User Token:[ \t]*([^\r\n]+)/im)?.[1];
  if (/not.logged.in|not.authenticated|unauthenticated|未登录|^[ \t]*Status:\s*(?:logged.out|signed.out)/im.test(text)) return { account, state: "needs-login" };
  const ready = token ? /^valid\b/i.test(token) : /^[ \t]*Status:[ \t]*authenticated\b/im.test(text);
  if (ready) {
    const duration = token?.match(/expires in\s+(?:(\d+)h\s*)?(?:(\d+)m\s*)?(?:(\d+)s)?/i);
    const remaining = duration?.slice(1).some(Boolean) ? (Number(duration[1] || 0) * 3600 + Number(duration[2] || 0) * 60 + Number(duration[3] || 0)) * 1000 : undefined;
    return { account, state: account ? "ready" : "needs-login", remaining };
  }
  if (/^[ \t]*Refresh Token:[ \t]*(?:expired|invalid|revoked)\b/im.test(text)) return { account, state: "needs-login" };
  const refreshValid = /^[ \t]*Refresh Token:[ \t]*valid\b/im.test(text);
  const refreshHint = token && /^expired\b/i.test(token) && /^[ \t]*Hint:[ \t]*Token will auto-refresh on next command\.?[ \t]*\r?$/im.test(text);
  if (account && (refreshValid || refreshHint)) return { account, state: "refreshable" };
  if (/expired|invalid|revoked|失效|过期/im.test(text)) return { account, state: "needs-login" };
  return { account, state: "unavailable" };
}
