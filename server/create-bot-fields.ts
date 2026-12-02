import { BOT_PROFILE_LIMITS } from "../shared/bot-profile.ts";
import type { ModelSelection } from "./contracts.ts";
import type { RosterMember } from "./peer-roster.ts";
import { canReadBotProfile } from "./bot-profile-access.ts";

export interface CopySource extends RosterMember {
  soul?: string;
  modelSelection: ModelSelection;
}

export type CreateBotFields =
  | { name: string; role: string; instructions: string; soul: string; modelSelection?: ModelSelection }
  | { status: number; error: string };

/** A readable same-account bot may supply the role, SOUL and model for a new copy. */
export function createBotFields(body: Record<string, unknown>, chief: RosterMember, bots: readonly CopySource[]): CreateBotFields {
  const name = String(body.name ?? "").trim();
  const role = String(body.role ?? "").trim();
  const instructions = String(body.instructions ?? "").trim();
  if (body.copyFromBotId === undefined) return { name, role, instructions, soul: instructions };
  const id = typeof body.copyFromBotId === "string" ? body.copyFromBotId.trim() : "";
  const source = bots.find((bot) => bot.id === id);
  if (!source || !canReadBotProfile(chief, source)) {
    return { status: 404, error: "copy_from_bot_id must be the exact id of a readable bot on this account; use list_bots" };
  }
  // Extra instructions come after the copied ones, so a handover note can add to them.
  const soul = [(source.soul ?? "").trim(), instructions].filter(Boolean).join("\n\n");
  if (Buffer.byteLength(soul) > BOT_PROFILE_LIMITS.soul) {
    return { status: 400, error: `the copied instructions plus yours are over ${BOT_PROFILE_LIMITS.soul} bytes; shorten instructions` };
  }
  return { name, role: role || source.title?.trim() || "", instructions, soul, modelSelection: source.modelSelection };
}
