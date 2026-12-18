import { lstatSync } from "node:fs";
import { basename, join } from "node:path";
import type { BotLibrary } from "../../shared/bot-library.ts";
import { keptOriginal } from "../attachment-originals.ts";
import { ATTACHMENTS_DIR, deleteAttachment } from "../attachments.ts";
import type { VisibleSet } from "../bot-visibility.ts";
import { collectBotLibrary, type BotLibraryRows } from "../bot-library.ts";
import type { PublishedPageRecord } from "../pages/store.ts";
import { prepared, readMessage } from "../message-db.ts";
import { ownerOrAdmin, type RequestAuth } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface BotLibraryRouteDeps {
  bot(id: string): { id: string; threadId: string; tasks?: ReadonlyArray<{ threadId: string }> } | null | undefined;
  /** The same filter the GET /api/bots listing applies to this caller. */
  visibleFor(auth: RequestAuth): Pick<VisibleSet, "bot" | "thread">;
  pages(): readonly PublishedPageRecord[];
  keptAttachments(): ReadonlySet<string> | null;
  rows?: BotLibraryRows;
}

const LIBRARY = /^\/api\/bots\/([\w-]+)\/library$/;
const DELETE_ATTACHMENT = /^\/api\/bots\/([\w-]+)\/library\/delete-attachment$/;

/** GET /api/bots/:id/library: the pages, apps and files the bot made in all of its conversations (shared/bot-library.ts).
 * Security: only conversations this viewer can read are searched, so on a Team Cloud another person's private
 * conversation names nothing here; a bot they cannot see reads as one that does not exist. */
export function createBotLibraryRoutes(deps: BotLibraryRouteDeps): RouteHandler {
  return async ({ req, res, path, method, auth, json, readBody }) => {
    const match = method === "GET" ? LIBRARY.exec(path) : method === "POST" ? DELETE_ATTACHMENT.exec(path) : null;
    if (!match) return PASS;
    if (method === "POST" && !ownerOrAdmin(auth)) return json(res, 403, { error: "owner required" });
    if (method === "POST" && !/^application\/json\b/i.test(req.headers["content-type"] ?? "")) return json(res, 415, { error: "JSON required" });
    const body = method === "POST" ? await readBody(req, 16_384) : null;
    const bot = deps.bot(match[1]!), visible = deps.visibleFor(auth);
    if (!bot || !visible.bot(bot.id)) return json(res, 404, { error: "no such bot" });
    const threadIds = [...new Set([bot.threadId, ...(bot.tasks ?? []).map((task) => task.threadId)])].filter((threadId) => visible.thread(threadId));
    if (method === "POST") {
      const { threadId, messageId, path: requested } = body ?? {};
      if (!threadIds.includes(threadId) || typeof messageId !== "string" || typeof requested !== "string")
        return json(res, 404, { error: "no such file" });
      const message = readMessage(threadId, messageId);
      // Only a stored bot attachment may be deleted. A Markdown link or the attachment's source grants no write access.
      const file = message?.role === "bot" && message.kind === "text"
        ? message.attachments?.find(item => item.kind === "file" && item.path === requested) : undefined;
      const name = basename(requested);
      if (!file || !/^[a-f0-9-]{36}\.[a-z0-9]+$/i.test(name) || file.path !== join(ATTACHMENTS_DIR, name))
        return json(res, 404, { error: "no such file" });
      const kept = deps.keptAttachments();
      if (!kept || kept.has(name) || keptOriginal(file.path, ATTACHMENTS_DIR) ||
          prepared("SELECT 1 FROM messages WHERE NOT (thread_id = ? AND id = ?) AND instr(json, ?) > 0 LIMIT 1").get(threadId, messageId, name))
        return json(res, 409, { error: "attachment in use" });
      if (!lstatSync(ATTACHMENTS_DIR).isDirectory() || !lstatSync(file.path, { throwIfNoEntry: false })?.isFile())
        return json(res, 404, { error: "no such file" });
      deleteAttachment(file.path);
      if (lstatSync(file.path, { throwIfNoEntry: false })) return json(res, 409, { error: "attachment in use" });
      return json(res, 200, { ok: true });
    }
    return json(res, 200, collectBotLibrary({ botId: bot.id, threadIds, pages: deps.pages(), ...(deps.rows ? { rows: deps.rows } : {}) }) satisfies BotLibrary);
  };
}
