import { valueInWorld } from "./cdp/evaluate.ts";
import type { CdpPage } from "./cdp/page.ts";

const OBSERVE = `(() => {
  const visible = element => element.getClientRects().length > 0 && getComputedStyle(element).visibility === "visible";
  if (document.readyState !== "complete") return "unknown";
  if (Array.from(document.querySelectorAll('input[type=password],input[type=email],input[autocomplete=username],input[autocomplete=one-time-code],iframe[src*=captcha]')).some(visible)) return "form";
  return Array.from(document.querySelectorAll('a,button,[role=button]')).some(el => visible(el)
    && /^(?:sign out|log out|logout|退出登录|注销登录|退出账号|登出)$/i.test((el.getAttribute("aria-label") || el.textContent || "").trim())) ? "account" : "unknown";
})()`;

export async function observeLogin(page: CdpPage) {
  const url = new URL(page.url());
  if (!["https:", "http:"].includes(url.protocol) || page.dialogs.pending) return null;
  const frames = page.frames;
  const state = await valueInWorld<"form" | "account" | "unknown">(frames, frames.mainFrameId, OBSERVE);
  if (page.url() !== url.href) return null;
  return { tab: page.targetId, origin: url.origin, state };
}
