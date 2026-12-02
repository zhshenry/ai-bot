const SELF_SETTINGS = new Set(["title", "description", "soul", "notifications", "speakReplies", "voice", "voiceNotes", "voiceNoteEveryReply"]);
const SELF_ENTRIES = new Set(["bots.name", "bots.color", "bots.picture", "bots.avatar"]);

/** A bot-local write never names another bot, a batch, an approval mode, a computer or a global setting. */
export function isSelfBotSetting(id: string, value: unknown, botId: string): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const fields = value as Record<string, unknown>;
  if (fields.botId !== botId || fields.botIds !== undefined || "restore" in fields) return false;
  return SELF_ENTRIES.has(id) || (id === "bots.settings" && Object.keys(fields).every((key) => key === "botId" || SELF_SETTINGS.has(key)));
}
