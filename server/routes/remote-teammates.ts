import { PASS, type RouteHandler } from "./table.ts";

export const retiredRemoteTeammateRoutes: RouteHandler = async ({ path, res, json }) => {
  if (!/^\/api\/remote-teammates(?:\/|$)/.test(path)) return PASS;
  return json(res, 410, { error: "Remote Bot API teammates are no longer available.", code: "remote_teammates_retired" });
};
