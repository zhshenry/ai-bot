import { useRef, useState } from "react";
import { Loader2 } from "lucide-react";

import { appSwitchPatch, botAppScope } from "@/lib/bot-app-access";
import { t } from "@/lib/i18n";
import { mcpServersOfBot, mcpSwitch, type McpServerSummary } from "@/lib/mcp-servers";
import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import type { Bot } from "@/state/store";
import { useStoreActions, useStoreSelector } from "@/state/store-select";
import { EMAIL_SLUG } from "../../shared/email";
import { BotAvatar } from "./Avatar";
import { botsForApps } from "./AppGrantPrompt";
import { BotSwitch } from "./bot-panel/rows";

type AppAccess = { kind: "email" } | { kind: "mcp"; server: McpServerSummary; servers: McpServerSummary[] };

export function AppBotAccess({ app, access, disabled = false }: { app: string; access: AppAccess; disabled?: boolean }) {
  const allBots = useStoreSelector(state => state.bots);
  const instances = useStoreSelector(state => state.instances);
  const { dispatch, flushBotPatches } = useStoreActions();
  const admin = useOwnerOrAdmin();
  const [saving, setSaving] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  const pending = useRef(false);

  if (admin !== true) return null;
  const bots = access.kind === "email"
    ? botsForApps(allBots, instances)
    : allBots.filter(bot => !bot.hidden && (!access.server.bot || access.server.bot === bot.id));
  if (!bots.length) return null;

  const allowed = (bot: Pick<Bot, "connectorScopes" | "connectorTools" | "mcpServers">) => access.kind === "email"
    ? botAppScope(bot, EMAIL_SLUG) !== null
    : bot.mcpServers == null || bot.mcpServers.includes(access.server.name);
  const unavailable = (bot: Bot) => disabled || Boolean(bot.busy) || (access.kind === "mcp" && (!access.server.enabled || access.server.offFor?.includes(bot.id)));
  const toggle = async (bot: Bot) => {
    if (pending.current || unavailable(bot)) return;
    const next = !allowed(bot);
    const patch = access.kind === "email"
      ? appSwitchPatch(bot, [EMAIL_SLUG], EMAIL_SLUG, next)
      : { mcpServers: mcpSwitch(mcpServersOfBot(access.servers, bot.id), bot.mcpServers, access.server.name) };
    pending.current = true;
    setSaving(bot.id);
    setError(null);
    setSaved(false);
    try {
      dispatch({ type: "updateBot", botId: bot.id, patch });
      const result = await flushBotPatches(bot.id);
      if (!result || allowed(result) !== next) setError(t("apps.botAccessSaveFailed"));
      else setSaved(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : t("apps.botAccessSaveFailed"));
    } finally {
      pending.current = false;
      setSaving(null);
    }
  };

  return <details data-app-bot-access={access.kind === "email" ? EMAIL_SLUG : access.server.name} className="mt-2 text-[12px] text-ink-secondary">
    <summary className="cursor-pointer break-words font-medium text-ink">{t("apps.whichBots", { app })}</summary>
    <p className="mt-2 leading-relaxed">{t("apps.botAccessHint")}</p>
    <div className="mt-1 divide-y divide-hairline/40">
      {bots.map(bot => <div key={bot.id} className="flex min-h-11 items-center gap-2.5 py-2">
        <BotAvatar bot={bot} size={24} animated={false} />
        <div className="min-w-0 flex-1">
          <div className="break-words text-[13px] font-medium text-ink">{bot.name}</div>
          {bot.busy && <p className="text-[12px]">{t("apps.botAccessBusy")}</p>}
          {access.kind === "mcp" && access.server.offFor?.includes(bot.id) && <p className="text-[12px]">{t("mcp.offFor", { bots: bot.name })}</p>}
        </div>
        {saving === bot.id && <Loader2 size={13} aria-hidden="true" className="shrink-0 animate-spin" />}
        <BotSwitch color={bot.color} checked={allowed(bot)} disabled={Boolean(unavailable(bot))} aria-disabled={Boolean(saving) || Boolean(unavailable(bot))}
          aria-label={t("botSettings.simple.appToggle", { name: bot.name, app })} onClick={() => void toggle(bot)} className="shrink-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-40" />
      </div>)}
    </div>
    {error && <p role="alert" className="mt-2 text-danger">{error}</p>}
    {saving ? <p role="status" className="mt-2">{t("common.saving")}</p> : saved && <p role="status" className="mt-2">{t("common.saved")}</p>}
  </details>;
}
