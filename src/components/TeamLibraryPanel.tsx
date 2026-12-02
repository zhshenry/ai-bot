import { t } from "@/lib/i18n";
import { orgCardAction, orgPackagePreview, type OrgLibraryListing, type OrgLibraryPackage } from "@/lib/org-library";
import type { PackageDocument } from "../../shared/package-format";
import type { TemplateDetails } from "../../shared/share-card";
import type { Routine } from "@/lib/routines";
import { api, useStore, type Bot, type Group } from "@/state/store";
import { ArrowLeft, Check, Loader2, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BotCreationDraft } from "@/lib/bot-creation-draft";
import { stoppedAtBotLimit } from "@/lib/bot-limit";
import { createConfiguredBot } from "@/lib/create-configured-bot";
import { DR_EGGBOT, drEggbotTemplate } from "@/lib/dr-eggbot-template";
import { announceNewBot, freeName, reportsToFor, startingTemplate, type BotDefaultsAnswer } from "@/lib/new-bot";
import { useShowThreads } from "@/lib/thread-preferences";
import { currentTeamPeople } from "@/state/team-people";
import { MausAvatar } from "./Avatar";
import { DrEggbotTemplatePreview } from "./DrEggbotTemplatePreview";
import { OrgLibraryTab } from "./TeamLibraryPanelOrg";
import { TemplateDetailsBody } from "./TemplateCard";

export interface TeamImportResult {
  name: string;
  members: number;
  presets?: number;
  connections?: number;
}

type Pending = { kind: "org"; details: TemplateDetails; org: OrgLibraryPackage } | { kind: "dr-eggbot" };

export function TeamLibraryPanel({
  onClose,
  onImported,
  returnFocusRef,
}: {
  onClose: () => void;
  onImported: (result: TeamImportResult) => void;
  returnFocusRef: React.RefObject<HTMLButtonElement | null>;
}) {
  const { state, dispatch } = useStore();
  const showThreads = useShowThreads();
  const dialogRef = useRef<HTMLDivElement>(null);
  const creating = useRef(false);
  const drEggbotCard = useRef<HTMLButtonElement>(null);
  const [pending, setPending] = useState<Pending | null>(null);
  const [importing, setImporting] = useState(false);
  const [error, setError] = useState("");
  const [orgListing, setOrgListing] = useState<OrgLibraryListing | null>(null);
  const [orgBusy, setOrgBusy] = useState<string | null>(null);
  const [orgNotice, setOrgNotice] = useState("");
  const [orgError, setOrgError] = useState("");

  const loadOrgLibrary = useCallback(async () => {
    try {
      // SAFETY: this endpoint is owned by the app and returns OrgLibraryListing.
      setOrgListing((await api("/api/org-library")) as OrgLibraryListing);
    } catch {
      setOrgListing({ organization: null, packages: [] });
    }
  }, []);

  useEffect(() => {
    void loadOrgLibrary();
  }, [loadOrgLibrary]);

  useEffect(() => {
    dialogRef.current?.focus();
    return () => returnFocusRef.current?.focus();
  }, [returnFocusRef]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !importing) {
        event.preventDefault();
        event.stopPropagation();
        if (pending) {
          setPending(null);
          if (pending.kind === "dr-eggbot") requestAnimationFrame(() => drEggbotCard.current?.focus());
        }
        else onClose();
        return;
      }
      if (event.key !== "Tab") return;
      const dialog = dialogRef.current;
      const items = Array.from(
        dialog?.querySelectorAll<HTMLElement>(
          'button:not([disabled]), a[href], input:not([disabled]), [tabindex]:not([tabindex="-1"])',
        ) ?? [],
      ).filter((item) => !item.closest("[hidden]"));
      if (!dialog || items.length === 0) return;
      const first = items[0]!;
      const last = items.at(-1)!;
      if (event.shiftKey && (document.activeElement === first || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [importing, onClose, pending]);

  const loadOrgDetails = async (entry: OrgLibraryPackage) => {
    setOrgBusy(entry.packageId);
    setOrgError("");
    try {
      // SAFETY: this endpoint is owned by the app and returns the verified release.
      const preview = (await api(`/api/org-library/packages/${entry.packageId}`)) as { document: PackageDocument };
      setPending({ kind: "org", details: orgPackagePreview(preview.document), org: entry });
      setError("");
    } catch (cause) {
      setOrgError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      setOrgBusy(null);
    }
  };

  const addOrgPackage = async (entry: OrgLibraryPackage) => {
    setOrgBusy(entry.packageId);
    setImporting(true);
    setOrgError("");
    setOrgNotice("");
    setError("");
    try {
      // SAFETY: this endpoint is owned by the app and returns the added records.
      const response = (await api("/api/org-library/add", {
        method: "POST",
        body: JSON.stringify({ packageId: entry.packageId }),
      })) as { alreadyAdded: boolean; bots?: Bot[]; groups?: Group[]; routines?: Routine[]; connections?: unknown[] };
      for (const bot of response.bots ?? []) dispatch({ type: "botAdded", bot });
      for (const group of response.groups ?? []) dispatch({ type: "groupPatched", group });
      for (const routine of response.routines ?? []) dispatch({ type: "routinePatched", routine });
      const first = response.bots?.find((bot) => !bot.hidden);
      if (first) {
        dispatch({ type: "select", id: first.id });
        onImported({
          name: entry.name,
          members: response.bots!.length,
          ...(response.connections?.length ? { connections: response.connections.length } : {}),
        });
        return;
      }
      setPending(null);
      if (!response.alreadyAdded) setOrgNotice(t("orgLibrary.addedSkills", { name: entry.name }));
      await loadOrgLibrary();
    } catch (cause) {
      const message = cause instanceof Error ? cause.message : String(cause);
      if (pending) setError(message);
      else setOrgError(message);
      await loadOrgLibrary();
    } finally {
      setOrgBusy(null);
      setImporting(false);
    }
  };

  const addDrEggbot = async () => {
    if (creating.current || state.botCreationPending || stoppedAtBotLimit(state)) return;
    creating.current = true;
    setImporting(true);
    setError("");
    dispatch({ type: "botCreationPending", on: true });
    let draft: BotCreationDraft | undefined;
    try {
      const defaults = startingTemplate(await api<BotDefaultsAnswer>("/api/bot-defaults"), false);
      const template = drEggbotTemplate(defaults);
      template.profile.name = freeName(DR_EGGBOT.name, state.bots);
      draft = new BotCreationDraft(template, () => {});
      const startsOnAsk = draft.bot.approvalMode === "auto" && draft.bot.computer === "local";
      if (startsOnAsk) draft.patch({ approvalMode: "ask" });
      const team = currentTeamPeople();
      const result = await createConfiguredBot(draft, undefined, undefined, undefined, undefined,
        team ? reportsToFor(null, draft.bot.section, state.bots, team) ?? undefined : undefined);
      announceNewBot(dispatch, result.bot, result.warnings, { showThreads, paused: result.paused });
      if (startsOnAsk) dispatch({ type: "notice", notice: { kind: "note", botName: null, text: t("newBot.startsOnAsk", { name: result.bot.name }) } });
      onImported({ name: result.bot.name, members: 1 });
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      draft?.dispose();
      creating.current = false;
      setImporting(false);
      dispatch({ type: "botCreationPending", on: false });
    }
  };

  const primary = "flex shrink-0 items-center justify-center gap-2 rounded-full bg-accent px-5 py-2.5 text-[14px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-60";

  return createPortal(
    // Dim only: a full-window backdrop blur is redrawn every frame without a GPU and keeps the page laggy while it is open.
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 sm:p-6"
      onMouseDown={(event) => event.target === event.currentTarget && !importing && onClose()}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-busy={importing}
        aria-labelledby="team-library-title"
        tabIndex={-1}
        className="animate-pop-in flex h-[min(780px,calc(100dvh-2rem))] w-full max-w-[1040px] flex-col overflow-hidden rounded-2xl border border-hairline/50 bg-panel shadow-2xl shadow-black/50 outline-none"
      >
        <header className="flex items-start justify-between gap-4 px-6 pb-3 pt-6 sm:px-8 sm:pt-7">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              {pending && (
                <button
                  onClick={() => {
                    setPending(null); setError("");
                    if (pending.kind === "dr-eggbot") requestAnimationFrame(() => drEggbotCard.current?.focus());
                  }}
                  disabled={importing}
                  className="rounded-lg p-1.5 text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-50"
                  aria-label={t("templates.back")}
                >
                  <ArrowLeft size={18} />
                </button>
              )}
              <h2 id="team-library-title" className="truncate text-[24px] font-semibold leading-8 tracking-[-0.01em] text-ink">
                {pending?.kind === "org" ? pending.details.name : pending ? DR_EGGBOT.name : t("templates.title")}
              </h2>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1">
            <button
              onClick={onClose}
              disabled={importing}
              className="rounded-lg p-2 text-ink-secondary hover:bg-raised hover:text-ink disabled:opacity-50"
              aria-label={t("templates.close")}
            >
              <X size={21} />
            </button>
          </div>
        </header>

        {pending ? (
          <>
            <div className="min-h-0 flex-1 overflow-y-auto px-6 pb-6 pt-4 sm:px-8">
              {pending.kind === "dr-eggbot" ? <DrEggbotTemplatePreview /> : <div className="max-w-2xl"><TemplateDetailsBody details={pending.details} /></div>}
              {error && <div role="alert" className="mt-4 rounded-lg bg-danger/10 px-3 py-2 text-[13px] text-danger">{error}</div>}
            </div>
            <footer className="flex items-center justify-end gap-3 border-t border-hairline/35 px-6 py-4 sm:px-8">
              {pending.kind === "dr-eggbot" ? (
                <button type="button" data-create-dr-eggbot onClick={() => void addDrEggbot()} disabled={importing || state.botCreationPending} className={primary}>
                  {importing && <Loader2 size={15} className="animate-spin" />}
                  {t(importing ? "templates.drEggbot.creating" : "templates.drEggbot.create")}
                </button>
              ) : orgCardAction(pending.org) === "add" ? (
                <button onClick={() => void addOrgPackage(pending.org)} disabled={importing} aria-label={t("orgLibrary.addAria", { name: pending.org.name })} className={primary}>
                  {importing && <Loader2 size={15} className="animate-spin" />}
                  {importing ? t("orgLibrary.adding") : t("orgLibrary.add")}
                </button>
              ) : (
                <span className="flex shrink-0 items-center gap-1 rounded-full bg-raised px-4 py-2 text-[13px] text-ink-secondary">
                  <Check size={14} className="text-success" />{t("orgLibrary.added")}
                </span>
              )}
            </footer>
          </>
        ) : (
          <>
            <div data-template-gallery className="min-h-0 flex-1 overflow-y-auto px-6 pb-7 pt-4 sm:px-8">
              <div className="mb-8 grid grid-cols-1 gap-4 min-[480px]:grid-cols-2 md:grid-cols-3 lg:grid-cols-4">
                <button ref={drEggbotCard} type="button" data-bot-template="dr-eggbot" onClick={() => { setError(""); setPending({ kind: "dr-eggbot" }); }}
                  aria-label={t("templates.drEggbot.view")} className="flex min-h-[250px] min-w-0 flex-col items-center justify-center rounded-2xl bg-ink/[0.035] px-4 py-5 text-center text-ink transition-colors hover:bg-ink/[0.065] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus motion-reduce:transition-none">
                  <MausAvatar color={DR_EGGBOT.color} bodyId={DR_EGGBOT.mascotBody} size={88} animated={false} label={DR_EGGBOT.name} />
                  <span className="mt-4 text-[16px] font-medium">{DR_EGGBOT.name}</span>
                  <span className="mt-1 text-[13px] text-ink-secondary">{t("templates.drEggbot.title")}</span>
                  <span className="mt-2 text-[12px] leading-5 text-ink-secondary">{t("templates.drEggbot.description")}</span>
                </button>
              </div>
              {orgListing?.organization && (
                <section className="mb-8" aria-label={t("orgLibrary.tab", { name: orgListing.organization.name })}>
                  <div className="mb-2 text-[12px] font-medium text-ink-tertiary">{t("orgLibrary.tab", { name: orgListing.organization.name })}</div>
                  <OrgLibraryTab
                    listing={orgListing as OrgLibraryListing & { organization: { id: string; name: string } }}
                    busy={orgBusy}
                    notice={orgNotice}
                    error={orgError}
                    onAdd={(entry) => void addOrgPackage(entry)}
                    onDetails={(entry) => void loadOrgDetails(entry)}
                  />
                </section>
              )}
            </div>
          </>
        )}
      </div>
    </div>,
    document.body,
  );
}
