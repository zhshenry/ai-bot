import { useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { ArrowUpRight, Check, Copy, Ellipsis, History, RefreshCw, Search, X } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { cn } from "@/lib/cn";
import { copyText } from "@/lib/copy-text";
import { t } from "@/lib/i18n";
import {
  filterLocalAiSessions,
  type LocalAiAuthorizedBot,
  type LocalAiNativeSession,
  type LocalAiSessionCapabilities,
  type LocalAiSessionDeskActions,
  type LocalAiSessionFilter,
} from "../../shared/local-ai-apps";
import { ConfirmDialog } from "./ConfirmDialog";
import { ConnectionBlock, ConnectionList, ConnectionPill, ROW_BUTTON, RowAction } from "./DesktopConnections";
import { LocalAiNewSessionModal } from "./LocalAiNewSessionModal";
import { Select } from "./Select";

type ConfirmKind = "fork" | "compact" | "stop";

function Badge({ children, tone }: { children: string; tone: "running" | "waiting" | "local" | "cloud" }) {
  return (
    <span
      data-session-badge={tone}
      className={cn(
        "inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[11px] font-medium leading-4",
        tone === "running" && "bg-success/10 text-success",
        tone === "waiting" && "bg-warning/10 text-warning",
        tone === "cloud" && "bg-accent/10 text-accent-text",
        tone === "local" && "bg-ink/[0.06] text-ink-secondary",
      )}
    >
      {children}
    </span>
  );
}

function RenameDialog({
  session,
  onCancel,
  onSave,
}: {
  session: LocalAiNativeSession;
  onCancel(): void;
  onSave(nextTitle: string): Promise<void> | void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalDialog(ref, onCancel);
  const [value, setValue] = useState(session.title);
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    const trimmed = value.trim();
    if (!trimmed || saving) return;
    setSaving(true);
    try {
      await onSave(trimmed);
      onCancel();
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onCancel(); }}
    >
      <div
        ref={ref}
        role="dialog"
        data-look="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="ui-modal w-full max-w-[400px] rounded-2xl border border-hairline bg-panel p-5 text-[13px] text-ink shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 id={titleId} className="text-[15px] font-semibold">{t("localAi.sessions.renameTitle")}</h3>
          <button type="button" disabled={saving} aria-label={t("common.close")} className="rounded-full p-1 hover:bg-control" onClick={onCancel}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <input
          type="text"
          data-session-rename-input=""
          value={value}
          disabled={saving}
          maxLength={200}
          placeholder={t("localAi.sessions.renamePlaceholder")}
          onChange={(event) => setValue(event.currentTarget.value)}
          className="mt-3 h-9 w-full rounded-xl border border-hairline bg-composer px-3 text-[13px] text-ink focus:outline-2 focus:outline-offset-1 focus:outline-accent-border"
        />
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={saving} className="ui-button ui-button-md rounded-full border border-hairline bg-menu hover:bg-control" onClick={onCancel}>
            {t("common.cancel")}
          </button>
          <button type="button" data-session-rename-save="" disabled={saving || !value.trim()} className="ui-button ui-button-md ui-button-primary rounded-full" onClick={() => void submit()}>
            {t("common.save")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

function BindBotDialog({
  session,
  bots,
  onCancel,
  onConfirm,
}: {
  session: LocalAiNativeSession;
  bots: readonly LocalAiAuthorizedBot[];
  onCancel(): void;
  onConfirm(botId: string): Promise<void> | void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  useModalDialog(ref, onCancel);
  const [botId, setBotId] = useState(bots[0]?.id ?? "");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (!botId || saving) return;
    setSaving(true);
    try {
      await onConfirm(botId);
      onCancel();
    } finally {
      setSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/55 p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget && !saving) onCancel(); }}
    >
      <div
        ref={ref}
        role="dialog"
        data-look="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="ui-modal w-full max-w-[400px] rounded-2xl border border-hairline bg-panel p-5 text-[13px] text-ink shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 id={titleId} className="text-[15px] font-semibold">{t("localAi.sessions.bindSelectTitle")}</h3>
          <button type="button" disabled={saving} aria-label={t("common.close")} className="rounded-full p-1 hover:bg-control" onClick={onCancel}>
            <X size={16} aria-hidden="true" />
          </button>
        </div>
        <p className="mt-2 text-[12px] leading-[18px] text-ink-secondary">
          {t("localAi.sessions.bindSelectBody", { title: session.title })}
        </p>
        <div className="mt-3">
          <Select popup="menu" value={botId} disabled={saving} onChange={(event) => setBotId(event.currentTarget.value)} className="w-full">
            {bots.map((bot) => <option key={bot.id} value={bot.id}>{bot.name}</option>)}
          </Select>
        </div>
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" disabled={saving} className="ui-button ui-button-md rounded-full border border-hairline bg-menu hover:bg-control" onClick={onCancel}>
            {t("common.cancel")}
          </button>
          <button type="button" data-session-bind-confirm="" disabled={saving || !botId} className="ui-button ui-button-md ui-button-primary rounded-full" onClick={() => void submit()}>
            {t("localAi.sessions.bind")}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}

export function LocalAiSessionsDesk({
  appName,
  sessions,
  capabilities,
  bots,
  loading = false,
  actions,
}: {
  appName: string;
  sessions: readonly LocalAiNativeSession[];
  capabilities: LocalAiSessionCapabilities;
  bots: readonly LocalAiAuthorizedBot[];
  loading?: boolean;
  actions?: LocalAiSessionDeskActions;
}) {
  const [filter, setFilter] = useState<LocalAiSessionFilter>("all");
  const [query, setQuery] = useState("");
  const [newOpen, setNewOpen] = useState(false);
  const [menuSessionId, setMenuSessionId] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmState, setConfirmState] = useState<{ kind: ConfirmKind; session: LocalAiNativeSession } | null>(null);
  const [renaming, setRenaming] = useState<LocalAiNativeSession | null>(null);
  const [binding, setBinding] = useState<LocalAiNativeSession | null>(null);
  const [busy, setBusy] = useState(false);
  const menuContainerRef = useRef<HTMLDivElement>(null);

  const runningCount = useMemo(() => filterLocalAiSessions(sessions, "running", "").length, [sessions]);
  const boundCount = useMemo(() => sessions.filter((s) => Boolean(s.boundBotId)).length, [sessions]);
  const visible = useMemo(() => filterLocalAiSessions(sessions, filter, query), [sessions, filter, query]);

  useEffect(() => {
    if (!menuSessionId) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!menuContainerRef.current?.contains(event.target as Node)) setMenuSessionId(null);
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        menuContainerRef.current?.querySelector("button")?.focus({ preventScroll: true });
        setMenuSessionId(null);
      }
    };
    document.addEventListener("pointerdown", onPointerDown);
    window.addEventListener("keydown", onKeyDown, true);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("keydown", onKeyDown, true);
    };
  }, [menuSessionId]);

  const runConfirmed = async () => {
    if (!confirmState || busy) return;
    setBusy(true);
    try {
      const { kind, session } = confirmState;
      if (kind === "fork") await actions?.onFork?.(session);
      else if (kind === "compact") await actions?.onCompact?.(session);
      else if (kind === "stop") await actions?.onStop?.(session);
      setConfirmState(null);
    } finally {
      setBusy(false);
    }
  };

  const handleCopyResume = async (session: LocalAiNativeSession) => {
    if (!session.resumeCommand) return;
    await copyText(session.resumeCommand);
    setCopiedId(session.id);
    setMenuSessionId(null);
    window.setTimeout(() => setCopiedId((current) => (current === session.id ? null : current)), 1800);
  };

  const headerActions = (
    <div className="flex items-center gap-1.5">
      {actions?.onRefresh && (
        <RowAction disabled={loading} aria-label={t("localAi.quota.refresh")} onClick={() => void actions.onRefresh?.()}>
          <RefreshCw size={12} aria-hidden="true" className={cn(loading && "animate-spin")} />
        </RowAction>
      )}
      {capabilities.canCreate && actions?.onCreate && (
        <RowAction primary data-local-ai-new-session="" onClick={() => setNewOpen(true)}>
          {t("localAi.sessions.new")}
        </RowAction>
      )}
    </div>
  );

  return (
    <>
      <ConnectionList>
        <ConnectionBlock
          kind="local-ai-sessions"
          title={t("localAi.sessions.title")}
          icon={History}
          sub={t(capabilities.canCreate && actions?.onCreate ? "localAi.sessions.sub" : "localAi.sessions.manage")}
          label={runningCount > 0 ? t("localAi.sessions.runningCount", { count: runningCount }) : undefined}
          tone={runningCount > 0 ? "ready" : "neutral"}
          actions={headerActions}
        >
          <div data-local-ai-sessions-desk="" className="space-y-2.5 px-4 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label={t("localAi.sessions.title")}>
                {(["all", "running", "bound"] as const).map((id) => {
                  const active = filter === id;
                  const label = id === "all"
                    ? t("localAi.sessions.filterAll", { count: sessions.length })
                    : id === "running"
                      ? t("localAi.sessions.filterRunning", { count: runningCount })
                      : t("localAi.sessions.filterBound", { count: boundCount });
                  return (
                    <button
                      key={id}
                      type="button"
                      data-session-filter={id}
                      aria-pressed={active}
                      onClick={() => setFilter(id)}
                      className={cn(ROW_BUTTON, active ? "connection-primary" : "border-hairline bg-menu hover:bg-control")}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>

              <div className="flex h-7 min-w-[160px] flex-1 items-center gap-1.5 rounded-full border border-hairline bg-composer px-2.5 sm:max-w-[220px] sm:flex-initial">
                <Search size={13} aria-hidden="true" className="shrink-0 text-ink-tertiary" />
                <input
                  type="text"
                  data-session-search=""
                  value={query}
                  placeholder={t("localAi.sessions.searchPlaceholder")}
                  aria-label={t("localAi.sessions.searchPlaceholder")}
                  onChange={(event) => setQuery(event.currentTarget.value)}
                  className="min-w-0 flex-1 bg-transparent text-[12px] text-ink placeholder:text-ink-tertiary focus:outline-none"
                />
                {query && (
                  <button type="button" aria-label={t("hub.clear")} className="text-ink-tertiary hover:text-ink" onClick={() => setQuery("")}>
                    <X size={12} aria-hidden="true" />
                  </button>
                )}
              </div>
            </div>

            {visible.length === 0 ? (
              <div role="status" className="rounded-xl border border-hairline/70 bg-control/30 px-3 py-5 text-center text-[12px] text-ink-secondary">
                {sessions.length === 0 ? t("localAi.sessions.empty") : t("localAi.sessions.emptyFiltered")}
              </div>
            ) : (
              <div className="divide-y divide-hairline overflow-visible rounded-xl border border-hairline/80 bg-menu/60">
                {visible.map((session) => {
                  const canOpen = Boolean((session.canOpenNative ?? capabilities.canOpenNative) && actions?.onOpenNative);
                  const canBind = capabilities.canBind && session.canBind !== false;
                  const menuItems = [
                    session.boundBotId && canBind && actions?.onUnbind ? "unbind" as const : null,
                    session.canRename && actions?.onRename ? "rename" as const : null,
                    session.canFork && actions?.onFork ? "fork" as const : null,
                    session.canCompact && actions?.onCompact ? "compact" as const : null,
                    session.canStop && (session.state === "running" || session.state === "waiting-user") && actions?.onStop ? "stop" as const : null,
                    session.resumeCommand ? "copy" as const : null,
                  ].filter(item => item !== null);
                  const menuOpen = menuSessionId === session.id;
                  const meta = [
                    session.cwd,
                    session.model,
                    session.updatedAt,
                    session.boundBotName ? t("localAi.sessions.boundTo", { bot: session.boundBotName }) : undefined,
                  ].filter(Boolean).join(" · ");

                  return (
                    <div
                      key={session.id}
                      data-native-session-row={session.id}
                      className="flex flex-col gap-2 px-3 py-2.5 sm:flex-row sm:items-center sm:justify-between"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className="min-w-0 truncate text-[13px] font-medium text-ink" title={session.title}>
                            {session.title}
                          </span>
                          {session.state === "running" && <Badge tone="running">{t("localAi.sessions.state.running")}</Badge>}
                          {session.state === "waiting-user" && <Badge tone="waiting">{t("localAi.sessions.state.waiting")}</Badge>}
                          {session.state === "unknown" && <Badge tone="waiting">{t("localAi.sessions.state.unknown")}</Badge>}
                          {session.origin === "local" && <Badge tone="local">{t("localAi.sessions.origin.local")}</Badge>}
                          {session.origin === "cloud" && <Badge tone="cloud">{t("localAi.sessions.origin.cloud")}</Badge>}
                        </div>
                        {meta && (
                          <div className="truncate font-mono text-[11px] leading-4 text-ink-secondary" title={meta}>
                            {meta}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 sm:shrink-0">
                        {session.boundBotId && session.boundBotName && session.canContinue !== false && actions?.onContinue ? (
                          <button
                            type="button"
                            data-app-action=""
                            data-session-continue={session.id}
                            className={cn(ROW_BUTTON, "border-transparent bg-accent/10 text-accent-text hover:bg-accent/15")}
                            onClick={() => void actions.onContinue?.(session)}
                          >
                            {t("localAi.sessions.continueIn", { bot: session.boundBotName })}
                          </button>
                        ) : !session.boundBotId && canBind && actions?.onBind && bots.length > 0 ? (
                          <RowAction
                            data-session-bind={session.id}
                            quiet
                            onClick={() => {
                              if (bots.length === 1) void actions.onBind?.(session, bots[0]!.id);
                              else setBinding(session);
                            }}
                          >
                            {t("localAi.sessions.bind")}
                          </RowAction>
                        ) : null}

                        {canOpen && (
                          <RowAction
                            data-session-open-native={session.id}
                            quiet
                            onClick={() => void actions?.onOpenNative?.(session)}
                          >
                            <span>{t("localAi.sessions.openNative", { app: appName })}</span>
                            <ArrowUpRight size={11} aria-hidden="true" />
                          </RowAction>
                        )}

                        {copiedId === session.id && (
                          <ConnectionPill label={t("localAi.quota.copied")} tone="ready" />
                        )}

                        {menuItems.length > 0 && (
                          <div ref={menuOpen ? menuContainerRef : undefined} className="relative">
                            <button
                              type="button"
                              data-session-more={session.id}
                              aria-label={t("localAi.sessions.more")}
                              aria-haspopup="menu"
                              aria-expanded={menuOpen}
                              className={cn(ROW_BUTTON, "border-hairline bg-menu px-1.5 hover:bg-control")}
                              onClick={() => setMenuSessionId((current) => (current === session.id ? null : session.id))}
                            >
                              <Ellipsis size={13} aria-hidden="true" />
                            </button>
                            {menuOpen && (
                              <div
                                role="menu"
                                data-session-menu={session.id}
                                onClickCapture={() => menuContainerRef.current?.querySelector("button")?.focus({ preventScroll: true })}
                                className="absolute end-0 top-full z-20 mt-1 min-w-[168px] rounded-xl border border-hairline bg-menu p-1 text-ink shadow-lg"
                              >
                                {menuItems.includes("unbind") && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    data-session-unbind={session.id}
                                    className="ui-menu-row w-full px-2.5 text-start text-[12px] hover:bg-raised"
                                    onClick={() => { setMenuSessionId(null); void actions?.onUnbind?.(session); }}
                                  >
                                    {t("localAi.sessions.unbind")}
                                  </button>
                                )}
                                {menuItems.includes("rename") && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="ui-menu-row w-full px-2.5 text-start text-[12px] hover:bg-raised"
                                    onClick={() => { setMenuSessionId(null); setRenaming(session); }}
                                  >
                                    {t("localAi.sessions.rename")}
                                  </button>
                                )}
                                {menuItems.includes("fork") && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="ui-menu-row w-full px-2.5 text-start text-[12px] hover:bg-raised"
                                    onClick={() => { setMenuSessionId(null); setConfirmState({ kind: "fork", session }); }}
                                  >
                                    {t("localAi.sessions.fork")}
                                  </button>
                                )}
                                {menuItems.includes("compact") && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="ui-menu-row w-full px-2.5 text-start text-[12px] hover:bg-raised"
                                    onClick={() => { setMenuSessionId(null); setConfirmState({ kind: "compact", session }); }}
                                  >
                                    {t("localAi.sessions.compact")}
                                  </button>
                                )}
                                {menuItems.includes("copy") && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="ui-menu-row w-full px-2.5 text-start text-[12px] hover:bg-raised"
                                    onClick={() => void handleCopyResume(session)}
                                  >
                                    {copiedId === session.id ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
                                    <span>{t("localAi.sessions.copyResume")}</span>
                                  </button>
                                )}
                                {menuItems.includes("stop") && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    className="ui-menu-row w-full px-2.5 text-start text-[12px] text-danger hover:bg-raised"
                                    onClick={() => { setMenuSessionId(null); setConfirmState({ kind: "stop", session }); }}
                                  >
                                    {t("localAi.sessions.stop")}
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            <p data-session-sync-boundary="" className="text-[11px] leading-4 text-ink-tertiary">
              {capabilities.syncBoundaryHint ?? t("localAi.sessions.syncBoundary")}
            </p>
          </div>
        </ConnectionBlock>
      </ConnectionList>

      {newOpen && actions?.onCreate && (
        <LocalAiNewSessionModal
          appName={appName}
          bots={bots}
          capabilities={capabilities}
          onClose={() => setNewOpen(false)}
          onCreate={actions.onCreate}
        />
      )}

      {renaming && actions?.onRename && (
        <RenameDialog
          session={renaming}
          onCancel={() => setRenaming(null)}
          onSave={(nextTitle) => actions.onRename!(renaming, nextTitle)}
        />
      )}

      {binding && actions?.onBind && (
        <BindBotDialog
          session={binding}
          bots={bots}
          onCancel={() => setBinding(null)}
          onConfirm={(botId) => actions.onBind!(binding, botId)}
        />
      )}

      {confirmState && (
        <ConfirmDialog
          open
          layer="z-[70]"
          tone={confirmState.kind === "stop" ? "danger" : "neutral"}
          title={t(
            confirmState.kind === "fork"
              ? "localAi.sessions.confirmForkTitle"
              : confirmState.kind === "compact"
                ? "localAi.sessions.confirmCompactTitle"
                : "localAi.sessions.confirmStopTitle",
          )}
          body={t(
            confirmState.kind === "fork"
              ? "localAi.sessions.confirmForkBody"
              : confirmState.kind === "compact"
                ? "localAi.sessions.confirmCompactBody"
                : "localAi.sessions.confirmStopBody",
            { title: confirmState.session.title, app: appName },
          )}
          confirmLabel={t(
            confirmState.kind === "fork"
              ? "localAi.sessions.fork"
              : confirmState.kind === "compact"
                ? "localAi.sessions.compact"
                : "localAi.sessions.stop",
          )}
          pending={busy}
          onCancel={() => { if (!busy) setConfirmState(null); }}
          onConfirm={() => void runConfirmed()}
        />
      )}
    </>
  );
}
