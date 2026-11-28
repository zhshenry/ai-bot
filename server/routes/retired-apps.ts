import { isRetiredAppPath, RETIRED_APP_MESSAGE } from "../../shared/retired-connected-apps.ts";
import { PASS, type RouteHandler } from "./table.ts";

export const retiredAppRoutes: RouteHandler = async ({ path, res, json }) => isRetiredAppPath(path)
  ? json(res, 410, { error: RETIRED_APP_MESSAGE, code: "app_retired" })
  : PASS;
