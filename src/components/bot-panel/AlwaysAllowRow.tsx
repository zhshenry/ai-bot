import { useEffect, useState } from "react";
import { ChevronDown, KeyRound, ShieldCheck } from "lucide-react";
import { t } from "@/lib/i18n";
import { describeTool } from "@/lib/tool-approval-display";
import { api, type Bot } from "@/state/store";
import { useStoreActions, useStoreSelector } from "@/state/store-select";
import type { CommandAllowlistResponse, CommandAllowRule } from "../../../shared/command-allowlist";
import { BotInstructionsDialog } from "../BotInstructionsDialog";
import { ToolIcon } from "../ToolIcon";
import { NavRow } from "./rows";

function savedTool(key: string) {
  const match = /^provider-tool:(.+):([^:]+):([^:]+):([a-f0-9]{16})$/.exec(key);
  if (!match) return { title: key, source: t("toolApproval.origin.other"), icon: "tool" as const, raw: key };
  const [, provider, server, action, fingerprint] = match;
  const raw = `mcp__${server}__${action}`;
  const display = describeTool(raw, "");
  const [name, ...parts] = display.title.split(" · ");
  const brand = server === "gitlab" ? "GitLab" : server === "github" ? "GitHub" : name;
  const source = display.source === "connector" || server === "github" || server === "gitlab"
    ? `${brand} ${t("toolApproval.origin.connector")}`
    : display.source === "mcp" ? `${server} · MCP` : server;
  const title = server === "gitlab" && ["list_projects", "search_projects"].includes(action)
    ? t("botAccess.always.projects") : parts.join(" · ") || display.title;
  return { title, source, raw: `${raw} · ${fingerprint}`, provider, icon: server === "github" || server === "gitlab" ? server : display.icon } as const;
}

const pill = "shrink-0 rounded-full bg-control px-4 py-1.5 text-[13px] font-medium hover:bg-raised-hover disabled:opacity-50";

export function AlwaysAllowRow({ bot, patch, commands }: {
  bot: Bot; patch: (fields: { alwaysAllow: string[] }) => void; commands: boolean;
}) {
  const { flushBotPatches } = useStoreActions();
  const instances = useStoreSelector(state => state.instances);
  const tools = bot.alwaysAllow ?? [];
  const [rules, setRules] = useState<CommandAllowRule[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [revision, setRevision] = useState(0);
  const [tab, setTab] = useState<"tools" | "commands" | null>(null);
  const [expanded, setExpanded] = useState<string>();
  const [confirm, setConfirm] = useState<string>();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState(false);
  const base = `/api/bots/${encodeURIComponent(bot.id)}/command-allowlist`;
  const refresh = () => setRevision(value => value + 1);

  useEffect(() => {
    if (!commands) {
      setRules(null);
      setFailed(false);
      return;
    }
    const controller = new AbortController();
    setFailed(false);
    setRules(null);
    void api<CommandAllowlistResponse>(base, { signal: controller.signal }).then(result => {
      if (!controller.signal.aborted) setRules(result.rules);
    }).catch(() => { if (!controller.signal.aborted) setFailed(true); });
    window.addEventListener("command-allowlist-changed", refresh);
    return () => {
      controller.abort();
      window.removeEventListener("command-allowlist-changed", refresh);
    };
  }, [base, commands, revision]);

  const cancel = () => {
    setConfirm(undefined);
    setError(false);
  };
  const select = (next: typeof tab) => {
    if (saving) return;
    setTab(next);
    setExpanded(undefined);
    cancel();
  };
  const revoke = async (id: string) => {
    setSaving(true);
    setError(false);
    try {
      if (tab === "commands" && commands) {
        const result = await api<CommandAllowlistResponse>(`${base}/${encodeURIComponent(id)}`, { method: "DELETE" });
        setRules(result.rules);
      } else if (tab === "tools") {
        patch({ alwaysAllow: tools.filter(key => key !== id) });
        const saved = await flushBotPatches(bot.id);
        if (saved?.alwaysAllow?.includes(id)) {
          setError(true);
          return;
        }
      }
      setConfirm(undefined);
      setExpanded(undefined);
    } catch {
      setError(true);
    } finally {
      setSaving(false);
    }
  };

  const title = t("botAccess.always.title");
  const count = commands && !rules ? (failed ? "—" : "…") : t("botAccess.always.count", { count: tools.length + (commands ? rules?.length ?? 0 : 0) });
  const showCommands = tab === "commands" && commands;
  const entries = showCommands ? (rules ?? []).map(rule => ({ id: rule.id, title: rule.command, source: rule.cwd,
    icon: "terminal" as const, provider: rule.providerInstanceId, raw: rule.command }))
    : tab ? tools.map(id => ({ id, ...savedTool(id) })) : [];
  const tabs = commands && <div className="inline-flex rounded-full bg-ink/[0.05] p-[3px]">
    {(["tools", "commands"] as const).map(value => <button key={value} type="button" aria-pressed={tab === value}
      disabled={saving} onClick={() => select(value)} className="rounded-full px-3 py-1 text-[13px] font-medium text-ink-secondary aria-pressed:bg-ink/[0.09] aria-pressed:text-ink">
      {value === "tools" ? t("botAccess.toolGroups.title") : t("palette.commands")}
      <span className="ms-1.5 text-[12px]">{value === "tools" ? tools.length : rules?.length ?? (failed ? "—" : "…")}</span>
    </button>)}
  </div>;
  return <>
    <NavRow icon={KeyRound} title={title} value={count} data-panel-row="always-allow" aria-haspopup="dialog"
      onClick={() => select("tools")} />
    {(tab === "tools" || showCommands) && <BotInstructionsDialog bot={bot} title={title} icon={ShieldCheck} headerContent={tabs}
      className="h-[552px] max-w-[650px]" onClose={() => select(null)}
      onEscape={() => confirm && !saving ? cancel() : select(null)}>
      <p className="mb-3 text-[13px] leading-5 text-ink-secondary">{t(showCommands ? "botAccess.always.commands" : "botAccess.always.tools")}</p>
      {commands && failed && <p role="alert" className="mb-3 text-[13px] text-danger">{t("botAccess.always.loadFailed")}
        <button type="button" onClick={refresh} className="ms-2 text-accent-text">{t("commandAllowlist.retry")}</button></p>}
      {error && <p role="alert" className="mb-3 text-[13px] text-danger">{t("botAccess.always.failed")}</p>}
      {showCommands && !rules ? !failed && <p role="status">{t("commandAllowlist.loading")}</p> :
        <div className="divide-y divide-hairline/60 rounded-xl border border-hairline/60 bg-composer px-3 text-ink sm:px-4">
          {!entries.length && <p className="py-8 text-center text-[13px] text-ink-secondary">{t(showCommands ? "commandAllowlist.empty" : "botAccess.always.empty")}</p>}
          {entries.map(item => <div key={item.id} className="py-4">
            <div className="flex min-h-11 items-center gap-2 sm:gap-3">
              <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-start" aria-expanded={expanded === item.id}
                onClick={() => setExpanded(expanded === item.id ? undefined : item.id)}>
                {item.icon === "gitlab" ? <svg viewBox="0 0 24 24" aria-hidden="true" className="mx-2 size-7 shrink-0">
                  <path fill="#e24329" d="M.4 10.7 3.2 2c.2-.65 1-.66 1.24 0l2.45 7h10.22l2.45-7c.24-.66 1.04-.65 1.24 0l2.8 8.7Q25 15 20.7 18L12 24l-8.7-6Q-1 15 .4 10.7Z"/>
                  <path fill="#fc6d26" d="m.4 10.7 6.5-1.7 5.1 15-8.7-6Q-1 15 .4 10.7ZM23.6 10.7 17.1 9 12 24l8.7-6q4.3-3 2.9-7.3Z"/>
                  <path fill="#fca326" d="M.12 13 12 24l-8.7-6q-3-2-3.18-5ZM23.88 13 12 24l8.7-6q3-2 3.18-5Z"/>
                </svg> : <ToolIcon display={{ icon: item.icon }} />}
                <span className="min-w-0">
                  <span className="flex items-center gap-2 text-[15px] font-semibold"><span className="truncate">{item.title}</span>
                    <ChevronDown size={14} className={expanded === item.id ? "shrink-0 rotate-180" : "shrink-0"} /></span>
                  <span className="mt-0.5 block truncate text-[13px] text-ink-secondary">{item.source}</span>
                </span>
              </button>
              {confirm !== item.id && <button type="button" className={pill} disabled={saving} data-panel-action={`always-allow:${item.id}`}
                aria-label={t("botAccess.always.remove", { entry: item.title })} onClick={() => { setConfirm(item.id); setError(false); }}>
                {t("folderAccess.revoke")}</button>}
            </div>
            {(expanded === item.id || confirm === item.id) && <div className="mt-2 space-y-1 text-[13px] leading-5 text-ink-secondary [overflow-wrap:anywhere] sm:ms-[52px]">
              {item.provider && <p>{t("commandAllowlist.provider")} · {instances.find(i => i.instanceId === item.provider)?.displayName ?? item.provider}</p>}
              {showCommands ? <p>{t("commandAllowlist.folder")} · {item.source}</p> : item.provider && <p>{t("botAccess.always.scope")}</p>}
              <code className="block whitespace-pre-wrap text-[12px]">{item.raw}</code>
              {confirm === item.id && <>
                <p className="pt-2 text-ink">{t("botAccess.always.confirm")}</p>
                <div className="flex flex-wrap justify-end gap-2 pt-1">
                  <button type="button" autoFocus disabled={saving} className={pill} onClick={cancel}>{t("common.cancel")}</button>
                  <button type="button" disabled={saving} className={pill + " text-danger"} data-confirm-revoke="" onClick={() => void revoke(item.id)}>{t("botAccess.always.revoke")}</button>
                </div>
              </>}
            </div>}
          </div>)}
        </div>}
    </BotInstructionsDialog>}
  </>;
}
