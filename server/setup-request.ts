import { dataContextPrompt } from "../shared/data-context.ts";
import type { ResolvedSender } from "../shared/wire.ts";
import { linePersonKey } from "./host/thread-person.ts";
import { setupRequestLine } from "./initial-greeting.ts";
import type { RequestAuth } from "./request-auth.ts";
import { parseSetupCommand } from "./setup-mode.ts";
import type { BotRecord, Message, Store } from "./store.ts";
import { extractTurnImages } from "./turn-images.ts";
import { userError, type UserError } from "./user-errors.ts";

export type SetupRequestStore = Pick<Store, "bots" | "bot" | "taskByThread" | "messagesFor" | "patchMessage" | "appendMessage" | "patchTask">;

/** Setup offers depend on standing instructions, not the public display description. */
export function blankBot(bot: Pick<BotRecord, "soul" | "description">): boolean {
  return !bot.soul?.trim();
}

/** The greeting whose setup card is open in this conversation: its first line, while the bot is blank and nothing has
 * been written there yet, by anyone. */
export function openSetupOffer(store: SetupRequestStore, botId: string, threadId: string): Message | null {
  const bot = store.bot(botId);
  if (!bot || !blankBot(bot) || !store.taskByThread(botId, threadId)) return null;
  const thread = store.messagesFor(threadId);
  const greeting = thread[0];
  if (thread.some((message) => message.role === "user")) return null;
  return greeting?.setupOffer === true && greeting.role === "bot" ? greeting : null;
}

export type SetupAsk =
  | { ok: true; message: Message }
  | { ok: true; already: true }
  | { ok: true; picked: true }
  | ({ ok: false; status: 404 | 409 } & UserError);

/** Who presses, recorded only where several people share the place, and only for a signed-in person whose lines carry
 * them as their sender (`sender`, as the send route stores it): anyone else could never take their own mark. */
export function setupPresser(shared: boolean, auth: RequestAuth, sender: ResolvedSender | undefined): string | undefined {
  return shared && auth.kind === "session" ? sender?.id : undefined;
}

/** The press. A second press by the same person while the conversation waits changes nothing, so a double click says
 * the line once; anyone else's is refused. `by`: who pressed (setupPresser); only their next line takes the mark.
 * `picked`: a choice on the card, whose words the caller sends next, so the bot's own line is not said. */
export function askForSetup(store: SetupRequestStore, botId: string, threadId: string, language: string | undefined, by?: string,
  picked = false): SetupAsk {
  const bot = store.bot(botId);
  const task = bot ? store.taskByThread(botId, threadId) : null;
  if (!bot || !task) return { ok: false, status: 404, ...userError("serverError.setup.missingConversation") };
  if (task.setupRequest) {
    if (task.setupRequest.by && task.setupRequest.by !== by) return { ok: false, status: 409, ...userError("serverError.setup.someoneElse") };
    if (!picked || task.setupRequest.picked) return { ok: true, already: true };
  }
  const offer = openSetupOffer(store, botId, threadId);
  if (!offer) return { ok: false, status: 409, ...userError(blankBot(bot) ? "serverError.setup.started" : "serverError.setup.hasInstructions") };
  if (picked) {
    store.patchTask(botId, threadId, { setupRequest: { at: Date.now(), picked: true, ...(by ? { by } : {}) } });
    return { ok: true, picked: true };
  }
  const message = store.appendMessage(threadId, { role: "bot", kind: "text", text: setupRequestLine(language) });
  store.patchTask(botId, threadId, { setupRequest: { at: message.at, ...(by ? { by } : {}) } });
  return { ok: true, message };
}

/** The x on the chip or on the card: the conversation stops waiting and the card closes, so lines run as typed. Where
 * a presser is recorded, only they or an owner or admin may. */
export function cancelSetupRequest(store: SetupRequestStore, botId: string, threadId: string, by?: string,
  options: { admin?: boolean; guideAt?: number } = {}): "cleared" | "refused" | "unknown" {
  const task = store.bot(botId) ? store.taskByThread(botId, threadId) : null;
  if (!task) return "unknown";
  if (options.guideAt !== undefined && (task.setupRequest?.at !== options.guideAt || task.setupRequest.picked)) return "cleared";
  if (task.setupRequest?.by && task.setupRequest.by !== by && !options.admin) return "refused";
  if (task.setupRequest) store.patchTask(botId, threadId, { setupRequest: undefined });
  const greeting = store.messagesFor(threadId)[0];
  if (greeting?.setupOffer) store.patchMessage(threadId, greeting.id, { setupOffer: undefined });
  return "cleared";
}

/** A person left the team: every request they pressed stops waiting. How many. */
export function forgetSetupPresser(store: SetupRequestStore, person: string): number {
  let dropped = 0;
  for (const bot of store.bots) {
    for (const task of bot.tasks ?? []) {
      if (task.setupRequest?.by !== person) continue;
      store.patchTask(bot.id, task.threadId, { setupRequest: undefined });
      dropped++;
    }
  }
  return dropped;
}

export interface SetupTurn {
  botId: string;
  threadId: string;
  /** The stored line this turn answers. */
  line: Message;
  /** The person wrote it here: not a routine, another bot, a card, a coordination or an edit. */
  person: boolean;
  /** The line an edit replaced. */
  editedFrom?: string;
  /** The bot's model can set itself up (its tools are mounted); without them the line runs as typed. */
  mounted: boolean;
}

const command = (line: Message): boolean => (line.text ?? "").trimStart().startsWith("/");

export function takeSetupRequest(store: SetupRequestStore, turn: SetupTurn): Message | null {
  const { botId, threadId, line } = turn;
  if (line.role !== "user" || line.peerAsk || line.relayed || line.relay || line.fromApp) return null;
  if (line.setupRequest || line.setupGuide) return turn.mounted ? line : null;
  if (turn.person && parseSetupCommand(line.text ?? "")) {
    const waiting = store.taskByThread(botId, threadId)?.setupRequest;
    if (waiting && (!waiting.by || linePersonKey(line) === waiting.by)) store.patchTask(botId, threadId, { setupRequest: undefined });
    return mark(store, threadId, line, turn.mounted);
  }
  const edited = turn.editedFrom ? store.messagesFor(threadId).find((message) => message.id === turn.editedFrom) : undefined;
  if (edited?.setupRequest || edited?.setupGuide) {
    // Someone else's edit of the presser's line (a Team Cloud stores both senders) runs as typed.
    const author = linePersonKey(edited), editor = linePersonKey(line);
    return command(line) || (author && editor && author !== editor) ? null : mark(store, threadId, line, turn.mounted, edited.setupGuide);
  }
  if (!turn.person) return null;
  const waiting = store.taskByThread(botId, threadId)?.setupRequest;
  if (!waiting) return null;
  // Someone else in a shared place: their line runs as typed and the presser's request keeps waiting.
  if (waiting.by && linePersonKey(line) !== waiting.by) return null;
  store.patchTask(botId, threadId, { setupRequest: undefined });
  const bot = store.bot(botId);
  if (command(line) || !bot || !blankBot(bot)) return null;
  return mark(store, threadId, line, turn.mounted, !waiting.picked);
}

function mark(store: SetupRequestStore, threadId: string, line: Message, mounted: boolean, guide = false): Message | null {
  if (!mounted) return null;
  const patch = guide ? { setupGuide: true as const } : { setupRequest: true as const };
  return store.patchMessage(threadId, line.id, patch) ?? { ...line, ...patch };
}

/** The person's words as a typed /setup. */
export function setupCommandText(text: string): string {
  return parseSetupCommand(text) ? text : `/setup ${text}`;
}

/** What the bot reads for a setup request, from the stored line, so a direct send, a queued one, a retry and an edit
 * read alike: its words as a typed /setup (the command must come first to be read as one), then what the person was
 * looking at in the Data tab. `nativeImages`: the AI takes the line's pictures as images, not as their tags. */
export function setupTurnText(line: Message, nativeImages: boolean): string {
  const words = nativeImages ? extractTurnImages(line.text ?? "").text : line.text ?? "";
  const request = setupCommandText(words);
  return line.dataContext ? `${request}\n\n${dataContextPrompt(line.dataContext)}` : request;
}
