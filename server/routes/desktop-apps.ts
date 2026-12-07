import { DESKTOP_APPS } from "../../shared/desktop-apps.ts";
import { discoverDesktopApp } from "../desktop-apps/discovery.ts";
import { ownerOrAdmin } from "../request-auth.ts";
import { PASS, type RouteHandler } from "./table.ts";

export const desktopAppRoutes: RouteHandler = async ({ path, method, auth, res, json }) => {
  if (!path.startsWith("/api/desktop-apps/")) return PASS;
  if (!ownerOrAdmin(auth)) return json(res, 403, { error: "Only the owner or an administrator can inspect local Desktop installations." });
  const app = DESKTOP_APPS.find(app => path === `/api/desktop-apps/${app.id}`);
  if (!app) return PASS;
  res.setHeader("Cache-Control", "no-store");
  if (method !== "GET") return json(res, 405, { error: "Discovery is read-only; this app has no verified connection or write capability yet." });
  return json(res, 200, discoverDesktopApp(app.id));
};
