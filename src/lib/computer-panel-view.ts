export type ComputerPanelView = "computer" | "browser" | "files" | "data";

export function computerPanelTabs(): ComputerPanelView[] {
  return ["computer", "browser", "data", "files"];
}

export function resolveComputerPanelView(view: string): ComputerPanelView {
  return computerPanelTabs().find((tab) => tab === view) ?? "computer";
}

const STORAGE_PREFIX = "aibot-computer-panel-view";

function storageKey(botId: string): string {
  return `${STORAGE_PREFIX}:${botId}`;
}

export function readComputerPanelView(
  botId: string,
  storage: Pick<Storage, "getItem"> = localStorage,
): ComputerPanelView {
  try {
    const value = storage.getItem(storageKey(botId));
    if (value === "browser" || value === "files" || value === "data") return value;
  } catch {
  }
  return "computer";
}

export function writeComputerPanelView(
  botId: string,
  view: ComputerPanelView,
  storage: Pick<Storage, "setItem"> = localStorage,
): void {
  try {
    storage.setItem(storageKey(botId), view);
  } catch {
  }
}
