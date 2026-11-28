import { ONOSAN_MATERIALS } from "../../shared/app-settings";
import { windowPrefChanged } from "./window-pref-changes";

export { ONOSAN_MATERIALS };
export type OnosanMaterial = (typeof ONOSAN_MATERIALS)[number];

const KEY = "ai-bot-onosan-material";
const listeners = new Set<() => void>();
let material: OnosanMaterial = "normal";

export function isOnosanSkin(id: string): boolean {
  return id.startsWith("onosan-");
}

export function readOnosanMaterial(): OnosanMaterial {
  try {
    const stored = localStorage.getItem(KEY) ?? localStorage.getItem("onobot-onosan-material");
    if (ONOSAN_MATERIALS.includes(stored as OnosanMaterial)) return stored as OnosanMaterial;
  } catch {
  }
  return material;
}

export function paintOnosanMaterial(): void {
  document.documentElement.dataset.onosanMaterial = readOnosanMaterial();
}

export function applyOnosanMaterial(value: OnosanMaterial): void {
  material = value;
  try {
    localStorage.setItem(KEY, value);
  } catch {
  }
  paintOnosanMaterial();
  for (const listener of listeners) listener();
  windowPrefChanged();
}

export function subscribeOnosanMaterial(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
