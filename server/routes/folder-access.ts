import type { IncomingMessage } from "node:http";
import type { RequestAuth } from "../request-auth.ts";
import type { FolderAccessHost } from "../host/folder-access.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function createFolderAccessRoutes(options: {
  host: FolderAccessHost;
  botExists(botId: string): boolean;
  workspace(botId: string): string;
  authorized(req: IncomingMessage, auth: RequestAuth): boolean;
}): RouteHandler {
  return async ({ req, res, auth, path, method, url, readBody, json }) => {
    const match = /^\/api\/bots\/([\w-]{1,128})\/folder-access(?:\/([\w-]+))?$/u.exec(path);
    if (!match) return PASS;
    const authorized = () => options.authorized(req, auth);
    if (!authorized()) return void json(res, 403, { error: "Only the local owner can manage folder access.", folderAccessCode: "unauthorized" });
    const botId = match[1]!;
    if (!options.botExists(botId)) return void json(res, 404, { error: "This bot no longer exists." });
    try {
      if (method === "GET" && !match[2]) return void json(res, 200, { workspace: options.workspace(botId), grants: options.host.permissions.list(botId) });
      if (method === "DELETE" && match[2]) {
        options.host.permissions.revoke(botId, match[2]);
        return void json(res, 200, { ok: true });
      }
      if (method === "POST" && match[2]) {
        const body = await readBody(req) as Record<string, unknown>;
        if (!body || typeof body !== "object") throw Object.assign(new Error("Invalid folder permission request."), { status: 400 });
        const threadId = url.searchParams.get("threadId");
        if (!threadId) throw Object.assign(new Error("The conversation is required."), { status: 400 });
        return void json(res, 200, await options.host.respond(botId, threadId, match[2], body.behavior, body.path, authorized));
      }
      return void json(res, 405, { error: "Method not allowed." });
    } catch (cause) {
      const status = (cause as { status?: number }).status ?? 400;
      json(res, status, { error: cause instanceof Error ? cause.message : "Folder access could not be changed.", folderAccessCode: status === 403 ? "unauthorized" : status === 409 ? "changed" : "invalid" });
    }
  };
}
