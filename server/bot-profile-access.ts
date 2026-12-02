import { botOwner } from "../shared/bot-owner.ts";
import { canReach, type RosterMember } from "./peer-roster.ts";
import { botAvatarProfile } from "../shared/bot-avatar.ts";
import type { BotRecord } from "./store.ts";

/** Private records stay within the same account; visibility still applies within that account. */
export function canReadBotProfile(from: RosterMember, target: RosterMember): boolean {
  return botOwner(from) === botOwner(target) && (from.id === target.id || canReach(from, target));
}

export function crossBotProfileRefusal(fields: readonly string[]): string | null {
  return fields.some((field) => field !== "name" && field !== "soul")
    ? "Another bot may change only this bot's name and standing instructions; other profile settings are changed by the bot itself or the person."
    : null;
}

export function agentBotProfile(bot: BotRecord, full = false, self = false) {
  const soul = bot.soul ?? "";
  return { id: bot.id, name: bot.name, title: bot.title, section: bot.section?.trim() || "",
    model: bot.modelSelection.model, avatar: { ...botAvatarProfile(bot), color: bot.color, mascotBody: bot.mascotBody ?? "cursor",
      mascotBodyColor: bot.mascotBodyColor ?? null, mascotFaceColor: bot.mascotFaceColor ?? null, mascotMaterial: bot.mascotMaterial ?? null,
      avatarZoom: bot.avatarZoom ?? 1, avatarFocusX: bot.avatarFocusX ?? 0.5, avatarFocusY: bot.avatarFocusY ?? 0.5 },
    ...(full ? { soul } : { personaSummary: soul.replace(/\s+/g, " ").trim().slice(0, 120) }),
    ...(self ? { displayDescription: bot.description ?? "", voice: bot.voice ?? "", voiceNotes: bot.voiceNotes !== false,
      voiceNoteEveryReply: bot.voiceNoteEveryReply ?? null, speakReplies: bot.speakReplies === true,
      notifications: bot.notifications !== false } : {}) };
}

export function existingBotGroups(from: RosterMember, bots: readonly RosterMember[], sections: readonly string[]): string[] {
  const existing = [...new Set(["", ...sections])];
  return botOwner(from) === null ? existing : existing.filter((section) => section === (from.section?.trim() || "")
    || bots.some((bot) => canReadBotProfile(from, bot) && (bot.section?.trim() || "") === section));
}
