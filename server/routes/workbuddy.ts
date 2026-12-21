import { localConnectorAllows } from "../desktop-apps/connector.ts";
import { z } from "zod";
import type { WorkBuddyConnection } from "../desktop-apps/workbuddy-connection.ts";
import { WorkBuddyError } from "../desktop-apps/workbuddy-api.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function workBuddyRoutes(connection: WorkBuddyConnection): RouteHandler {
  return async ({ path, method, auth, req, res, readBody, json }) => {
    if (!/^\/api\/workbuddy(?:\/(?:login|check))?$/.test(path)) return PASS;
    res.setHeader("Cache-Control", "no-store");
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner or an administrator can manage WorkBuddy" });
    if (method !== "DELETE" && !localConnectorAllows("workbuddy-desktop", "checkin")) return json(res, 409, { error: "WorkBuddy check-in connector unavailable" });
    try {
      if (method === "GET" && path === "/api/workbuddy") return json(res, 200, await connection.status());
      if (method === "POST" && path.endsWith("/check")) return json(res, 200, await connection.status(true));
      if (path.endsWith("/login") && (method === "POST" || method === "DELETE")) {
        const { id } = z.object({ id: z.string().uuid() }).strict().parse(await readBody(req));
        if (method === "DELETE") { connection.cancel(id); return json(res, 200, await connection.status()); }
        const closed = () => { if (!res.writableEnded) connection.cancel(id); }; res.once("close", closed);
        try { return json(res, 200, await connection.authorize(id)); } finally { res.off("close", closed); }
      }
      if (method === "DELETE" && path === "/api/workbuddy") return json(res, 200, await connection.disconnect());
      return json(res, 405, { error: "Method not allowed" });
    } catch (error) { return json(res, 400, { error: "WorkBuddy connection could not be updated", problem: error instanceof WorkBuddyError ? error.problem : "protocol" }); }
  };
}
