import { localConnectorAllows } from "../desktop-apps/connector.ts";
import { z } from "zod";
import { fromOwnPage, fromPairedDevice, isProxied, ownerOrAdmin, provesSameOrigin } from "../request-auth.ts";
import type { OpenCodeAIChat } from "../desktop-apps/codeai-coding.ts";
import { CodeAIError } from "../desktop-apps/codeai-api.ts";
import { CodeAIOpenError, type CodeAIConnection } from "../desktop-apps/codeai-connection.ts";
import { PASS, type RouteHandler } from "./table.ts";

const openArgs = z.object({ botId: z.string().min(1).max(256), sessionId: z.string().min(1).max(256), project: z.string().min(1).max(4096).optional() }).strict();
export function codeAIRoutes(connection: CodeAIConnection, openChat?: OpenCodeAIChat): RouteHandler {
  return async ({ path, method, auth, req, res, json, readBody }) => {
    const desktop = path === "/api/codeai/connect" || path === "/api/codeai/window" || path === "/api/codeai/open";
    if (path !== "/api/codeai" && !desktop) return PASS;
    res.setHeader("Cache-Control", "no-store");
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner or an administrator can manage CodeAI" });
    if (method !== "DELETE" && !localConnectorAllows("codeai-desktop", "session")) return json(res, 409, { error: "CodeAI connector unavailable" });
    const abort = new AbortController(), closed = () => { if (!res.writableEnded) abort.abort(); }; res.once("close", closed);
    try {
      if (desktop) {
        if (method !== "POST") return json(res, 405, { error: "Method not allowed" });
        if (auth.kind !== "loopback" || isProxied(req) || fromPairedDevice(req, auth) || !fromOwnPage(req) || !provesSameOrigin(req)) return json(res, 403, { error: "Local desktop only" });
        if (path === "/api/codeai/connect") return json(res, 200, await connection.connectDesktop(abort.signal));
        if (path === "/api/codeai/window") return json(res, 200, await connection.linkWindow(abort.signal));
        const args = openArgs.parse(await readBody(req, 16384));
        if (!openChat || !await openChat(args.botId, args.sessionId, args.project, abort.signal)) return json(res, 409, { error: "CodeAI chat binding unavailable", problem: "binding" });
        return json(res, 200, { requested: true });
      }
      if (method === "GET") return json(res, 200, await connection.status());
      if (method === "POST") return json(res, 200, await connection.connect(abort.signal));
      if (method === "DELETE") return json(res, 200, await connection.disconnect());
      return json(res, 405, { error: "Method not allowed" });
    } catch (error) {
      if (error instanceof CodeAIOpenError) return json(res, 409, { error: "Cannot confirm CodeAI window navigation", problem: error.problem });
      return json(res, 400, { error: "CodeAI connection could not be updated", problem: error instanceof CodeAIError ? error.problem : "protocol" });
    }
    finally { res.off("close", closed); }
  };
}
