import type { MausColor, MausState, MausMotion } from "./mascot";
import { botAvatarColors, isOnoBody, type OnoBodyId } from "../../shared/ono-avatar";

const LEGACY_BODIES: Record<string, OnoBodyId> = {
  cursor: "ono-ring", blob: "ono-orb", circle: "ono-orb", squircle: "ono-square", capsule: "ono-pill",
  drop: "ono-drop", shield: "ono-square", hexagon: "ono-hex", diamond: "ono-diamond", star: "ono-star",
};

export function onoBody(id?: string | null): OnoBodyId | null {
  if (!id) return "ono-ring";
  return isOnoBody(id) ? id : LEGACY_BODIES[id] ?? null;
}

export const ONO_COLORS = ["blue", "cyan", "teal", "green", "yellow", "orange", "coral", "pink", "purple", "silver"] as const satisfies readonly MausColor[];

export function onoColor(color: MausColor) {
  const id = color === "teal" ? "mint" : color === "purple" ? "violet" : color === "silver" ? "graphite" : color === "red" ? "coral" : color === "chrome" ? "blue" : color;
  return botAvatarColors.find((entry) => entry.id === id) ?? botAvatarColors[0];
}

export function onoActivity(state: MausState, motion: MausMotion = "none") {
  if (["success", "celebrate"].includes(motion)) return "done";
  if (["failure", "alert", "surprise"].includes(motion)) return "interrupted";
  if (["arrive", "switch", "customize", "launch"].includes(motion)) return "replying";
  if (motion === "thinking" || state === "thinking") return "thinking";
  if (state === "searching" || state === "radar") return "searching";
  if (state === "sending" || state === "uploading") return "sending";
  if (state === "receiving" || state === "writing") return "replying";
  if (state === "loading" || state === "humming") return "waiting_bot";
  if (state === "alerting" || state === "notifying") return "waiting_user";
  if (state === "sad" || state === "angry" || state === "confused") return "interrupted";
  if (motion === "working" || state === "working" || state === "dictating") return "working";
  return "idle";
}
