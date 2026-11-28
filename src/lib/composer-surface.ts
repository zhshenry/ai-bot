export function isIslandChat(): boolean {
  return Boolean(globalThis.window?.ogb?.island && new URLSearchParams(globalThis.location?.search ?? "").get("window") === "island-chat");
}

export function composerDraftKey(id: string): string {
  return isIslandChat() ? "island:" + id : id;
}
