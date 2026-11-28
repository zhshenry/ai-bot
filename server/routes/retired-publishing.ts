import type { RouteHandler } from "./table.ts";
import { PASS } from "./table.ts";

export const PUBLISHING_RETIRED = "App publishing is not available.";

export function isRetiredPublishingPath(path: string): boolean {
  return /^\/api\/(?:published-apps|published-pages)(?:\/|$)/.test(path)
    || /^\/api\/threads\/[\w-]+\/messages\/[\w-]+\/app\/publish$/.test(path)
    || /^\/api\/internal\/(?:apps\/publish|pages\/(?:publish|unpublish))$/.test(path);
}

export const retiredPublishingRoutes: RouteHandler = async ({ path, res, json }) => {
  if (!isRetiredPublishingPath(path)) return PASS;
  return json(res, 410, { error: PUBLISHING_RETIRED, code: "app_publishing_retired" });
};
