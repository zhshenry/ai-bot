import { isRetiredPublishingPath, PUBLISHING_RETIRED } from "./retired-publishing.ts";
import { isRetiredAppPath, RETIRED_APP_MESSAGE } from "../../shared/retired-connected-apps.ts";
// The agents tools' internal calls that need only the capability's bot and conversation, its body and its folders: research,
// the helper models' decide and extract, what_changed, MausBot's notifications and the usage limits.
// Runs inside index.ts's /api/internal/ block, after the capability bearer is checked; each route answers its own paths
// and passes the rest on.


import { createBotUsageRoute } from "./bot-usage.ts";
import { createEngineLimitsRoutes, type EngineLimitsDeps } from "./engine-limits.ts";
import { createHelperToolRoutes, type HelperToolContext, type HelperToolDeps } from "./helper-tools.ts";
import { createMausBotNotificationRoutes, type LiveNotificationsDeps } from "./mausbot-notifications.ts";
import { PASS } from "./table.ts";
import { createWhatChangedRoutes, type WhatChangedDeps } from "./what-changed.ts";
import { continuousChatRoutes } from "./continuous-chat.ts";

export function createInternalToolRoutes(deps: { helpers: HelperToolDeps; notifications: LiveNotificationsDeps; engineLimits: EngineLimitsDeps; botUsage: Parameters<typeof createBotUsageRoute>[0];  whatChanged: WhatChangedDeps }) {
  const routes = [createHelperToolRoutes(deps.helpers), createWhatChangedRoutes(deps.whatChanged), createMausBotNotificationRoutes(deps.notifications), createBotUsageRoute(deps.botUsage), createEngineLimitsRoutes(deps.engineLimits)];
  return async (ctx: HelperToolContext & { threadId: string; url: URL; requireActive(): void }): Promise<typeof PASS | void> => {
    if (await continuousChatRoutes(ctx) !== PASS) return;
    if (isRetiredPublishingPath(ctx.path)) return void ctx.json(ctx.res, 410, { error: PUBLISHING_RETIRED, code: "app_publishing_retired" });
    if (isRetiredAppPath(ctx.path)) return void ctx.json(ctx.res, 410, { error: RETIRED_APP_MESSAGE, code: "app_retired" });
    for (const route of routes) if (await route(ctx) !== PASS) return;
    return PASS;
  };
}
