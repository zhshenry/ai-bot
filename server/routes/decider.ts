

import type { AppConfig } from "../config.ts";
import type { Decider } from "../decider/index.ts";
import { PASS, type RouteHandler } from "./table.ts";

export interface DeciderRouteDeps { decider: Pick<Decider, "testKey">; config(): AppConfig }
export function createDeciderRoutes(deps: DeciderRouteDeps): RouteHandler {
  return async ({ req, res, path, method, json, readBody }) => {
    if (path === "/api/decider/models") return json(res, 410, { error: "Auxiliary model catalogs are no longer available." });
    if (path !== "/api/decider/test" || method !== "POST") return PASS;
    res.setHeader("cache-control", "no-store");
    const body = await readBody(req, 8192);
    if (body?.provider !== undefined && body.provider !== "jev") return json(res, 400, { error: "Only Jev is supported for auxiliary decisions." });
    if (body?.key !== undefined && (typeof body.key !== "string" || body.key.trim().length > 512)) return json(res, 400, { error: "Enter a valid Jev API key." });
    const result = await deps.decider.testKey({ provider: "jev", ...(body?.key?.trim() ? { key: body.key.trim() } : {}) });
    return json(res, 200, result.ok ? { ok: true, latencyMs: result.latencyMs } : { ok: false, reason: result.reason, ...(result.status ? { status: result.status } : {}) });
  };
}
