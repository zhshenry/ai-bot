import { PASS, type RouteHandler } from "./table.ts";

export const retiredEngineRoutes: RouteHandler = async ({ path, res, json }) =>
  path === "/api/instances/antigravity-accounts" || /^\/api\/instances\/[\w.-]+\/leftover-files(?:\/remove)?$/.test(path)
    ? json(res, 410, { error: "Antigravity integration has been retired. Choose another model connection.", code: "engine_retired" })
    : PASS;
