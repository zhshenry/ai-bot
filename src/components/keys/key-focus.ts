import { useSyncExternalStore } from "react";
import type { Action } from "@/state/store";
import type { KeyId, KeySectionId } from "./key-catalog";
import { scrollParent, scrollWithin } from "@/lib/scroll-within";

/** A named open of the keys page: `row` is where it lands, the key's own row or a row in another section that uses it.
 * Every request is a new object, so following the same link again lands there again. */
export interface KeyFocusRequest { id?: KeyId; row?: KeyId; nonce: number }

const OPEN_KEYS = { type: "toggleAppSettings", open: true, section: "connections" } as const satisfies Action;

let latest: KeyFocusRequest | null = null;
let nonce = 0;
const watchers = new Set<() => void>();

function publish(next: KeyFocusRequest | null) {
  latest = next;
  for (const watch of Array.from(watchers)) watch();
}

/** Opens the credential's settings owner and requests its input or purpose row. With no credential, opens chat connections. */
export function openKeySettings(id?: KeyId, purpose?: KeyId): Action {
  requestKeyFocus(id, purpose);
  if (id === "box" || id === "vps") return { type: "toggleAppSettings", open: true, section: "computer" };
  if (id === "onePassword") return { type: "toggleAppSettings", open: true, section: "logins" };
  if (id === "jev" || id === "workersAi" || id === "customDecider" || id === "openrouterHelper") return { type: "toggleAppSettings", open: true, section: "decisionModel" };
  if (id === "imageSiliconflow" || id === "imageOpenai" || id === "imageGemini" || id === "imageCustom" || id === "imageSeedream" || id === "imageBailian") return { type: "toggleAppSettings", open: true, section: "imageGeneration" };
  if (id === "qwenLive" || id === "doubaoLive" || id === "liveKey" || id === "liveCalls" || purpose === "liveCalls") return { type: "toggleAppSettings", open: true, section: "realtimeServices" };
  if (id === "qwenTts" || id === "doubaoTts" || id === "tencentTts" || id === "geminiTts" || id === "customTts" || id === "siliconflowTts" || id === "minimaxTts" || id === "openai" || id === "deepseek" || id === "xai") return { type: "toggleAppSettings", open: true, section: "speechServices" };
  return OPEN_KEYS;
}

/** Requests a credential input or purpose row while the caller handles navigation. */
export function requestKeyFocus(id?: KeyId, purpose?: KeyId): void {
  nonce += 1;
  publish(id ? { id, row: purpose ?? id, nonce } : { nonce });
}

export function finishKeyFocus(request: KeyFocusRequest) {
  if (latest?.nonce === request.nonce) publish(null);
}

export function focusKeyRow(page: HTMLElement | null, request: KeyFocusRequest, section: KeySectionId): boolean {
  const row = request.row ? page?.querySelector<HTMLElement>(`[data-key-row="${request.row}"]`) : page?.querySelector<HTMLElement>(`[data-keys-section="${section}"]`);
  if (!row || row.closest("[hidden]")) return false;
  const scroller = scrollParent(row);
  if (scroller) scrollWithin(scroller, row, request.row ? "center" : "start", 16);
  if (!request.row) return true;
  row.querySelector<HTMLElement>("[data-key-input], [data-key-replace], [data-key-own], [data-key-open], input, button")?.focus({ preventScroll: true });
  row.setAttribute("data-key-highlight", "");
  window.setTimeout(() => row.removeAttribute("data-key-highlight"), 1600);
  return true;
}

function subscribe(watch: () => void) {
  watchers.add(watch);
  return () => { watchers.delete(watch); };
}

const snapshot = () => latest;

export function useKeyFocus(): KeyFocusRequest | null {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
