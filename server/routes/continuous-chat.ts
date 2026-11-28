import { PASS, type RouteContext } from "./table.ts";

export const CONTINUOUS_CHAT_REFUSAL = "Each bot has one continuous main chat. Separate chats are unavailable; continue here or assign work to an existing teammate. Saved history and background execution records remain available.";

export async function continuousChatRoutes({ method, path, res, json, requireActive }: Pick<RouteContext, "method" | "path" | "res" | "json"> & { requireActive(): void }) {
  if (method !== "POST" || (path !== "/api/internal/threads" && path !== "/api/internal/bursts" && !/^\/api\/internal\/threads\/[\w-]+\/close$/.test(path))) return PASS;
  requireActive();
  return json(res, 410, { error: CONTINUOUS_CHAT_REFUSAL, code: "continuous_chat" });
}
