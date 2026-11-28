import type { Action } from "@/state/store";

export const phonePairingSettingsAction = (): Extract<Action, { type: "toggleAppSettings" }> => ({
  type: "toggleAppSettings", open: true, section: "devices",
});

export function takePhonePairingRequest(href: string): string | null {
  const url = new URL(href);
  if (url.searchParams.get("desktop-settings") !== "phone") return null;
  url.searchParams.delete("desktop-settings");
  url.searchParams.delete("pair");
  return url.pathname + url.search + url.hash;
}
