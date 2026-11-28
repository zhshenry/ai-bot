import { json, type IngressDoor } from "../webhook-ingress.ts";
import { PASS, type RouteHandler } from "./table.ts";

export const BOT_API_RETIRED = "Bot API is no longer available.";
const gone = { error: BOT_API_RETIRED, code: "bot_api_retired" };

export const retiredBotApiRoutes: RouteHandler = async ({ path, res, json }) => {
  if (!/^\/api\/bots\/[^/]+\/bot-api(?:\/|$)/.test(path)) return PASS;
  return json(res, 410, gone);
};

export const retiredBotApiDoor: IngressDoor = async (_req, res, url) => {
  if (!/^\/hooks\/api\/bots\/[^/]+\/messages\/?$/.test(url.pathname)) return false;
  json(res, 410, gone);
  return true;
};
