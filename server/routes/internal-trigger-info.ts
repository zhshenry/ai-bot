import type { BotRecord } from "../store.ts";
import { listTriggers, triggerTarget } from "../trigger-tools.ts";
import type { addressFor } from "../webhook-address.ts";
import { PASS, type RouteContext } from "./table.ts";

type Automations = Pick<Parameters<typeof listTriggers>[0], "routines" | "webhooks" | "runs">;

export function createInternalTriggerInfoRoute(deps: {
  ownsConversation(botId: string, threadId: string): boolean;
  bot(id: string): BotRecord | null | undefined;
  automations(threadId: string): Automations;
  address(from: BotRecord, owner: BotRecord, threadId: string, triggerId: string): ReturnType<typeof addressFor>;
}) {
  return (ctx: Pick<RouteContext, "method" | "path" | "url" | "res" | "json"> & { from: BotRecord; threadId: string }) => {
    const { method, path, url, res, json, from, threadId } = ctx;
    if (method !== "GET" || path !== "/api/internal/triggers") return PASS;
    if (!deps.ownsConversation(from.id, threadId)) return json(res, 403, { error: "source conversation does not belong to sender" });
    const target = triggerTarget(from, url.searchParams.get("forBotId") ?? undefined, deps.bot);
    if ("error" in target) return json(res, target.status, { error: target.error });
    const triggerId = url.searchParams.get("triggerId") ?? undefined;
    const includeAddress = url.searchParams.get("includeAddress") === "1";
    if (includeAddress && !triggerId) return json(res, 400, { error: "includeAddress needs triggerId" });
    const owner = deps.bot(target.forBot?.botId ?? from.id)!;
    const result = listTriggers({
      botId: owner.id, triggerId, ...deps.automations(threadId),
      now: Date.now(), timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
    });
    if (triggerId && includeAddress && result.trigger?.kind === "webhook") {
      Object.assign(result.trigger, deps.address(from, owner, threadId, triggerId));
    }
    return json(res, 200, result);
  };
}
