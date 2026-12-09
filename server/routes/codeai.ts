import { ownerOrAdmin } from "../request-auth.ts";
import { CodeAIError } from "../desktop-apps/codeai-api.ts";
import type { CodeAIConnection } from "../desktop-apps/codeai-connection.ts";
import { PASS, type RouteHandler } from "./table.ts";

export function codeAIRoutes(connection: CodeAIConnection): RouteHandler {
  return async ({ path, method, auth, res, json }) => {
    if (path !== "/api/codeai") return PASS;
    res.setHeader("Cache-Control", "no-store");
    if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner or an administrator can manage CodeAI" });
    const abort = new AbortController(), closed = () => { if (!res.writableEnded) abort.abort(); }; res.once("close", closed);
    try {
      if (method === "GET") return json(res, 200, await connection.status());
      if (method === "POST") return json(res, 200, await connection.connect(abort.signal));
      if (method === "DELETE") return json(res, 200, await connection.disconnect());
      return json(res, 405, { error: "Method not allowed" });
    } catch (error) { return json(res, 400, { error: "CodeAI connection could not be updated", problem: error instanceof CodeAIError ? error.problem : "protocol" }); }
    finally { res.off("close", closed); }
  };
}
