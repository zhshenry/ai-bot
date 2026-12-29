import { AppWindow, ArrowLeft, Check, ChevronDown, ChevronRight, Chrome, ShieldCheck, X } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { useNativeViewObscured } from "@/lib/native-view-obscured";
import { api, type Bot, type ConfigStatus } from "@/state/store";
import { personalBrowserViews } from "@/state/personal-browser";
import { Select } from "../Select";

type Connection = { view: string; profile?: string };
const link = "shrink-0 rounded-lg px-2 py-1.5 text-[12px] text-accent hover:bg-accent/10 disabled:opacity-50";
const iconButton = "rounded-lg p-1.5 text-ink-secondary hover:bg-inset hover:text-ink";

export function useBrowserSession(bot: Bot, config: ConfigStatus | null | undefined, visible: boolean) {
  const { id: botId, threadId, browserProfile } = bot;
  const engine = config?.browserEngine;
  const profiles = config?.browserProfiles?.filter(item => item.browser === "chrome") ?? [];
  const local = visible && !!window.ogb && !config?.team && !profiles.some(item => item.id === browserProfile);
  const canConnect = local && engine?.myChrome && !engine.myChromeOn;
  const scope = local ? JSON.stringify([botId, threadId, browserProfile, engine?.engine, canConnect]) : "";
  const [grant, setGrant] = useState<(Connection & { scope: string }) | null>(null);
  const personal = scope && grant?.scope === scope ? grant : null;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<"menu" | "connect" | null>(null);
  const [ready, setReady] = useState(false);
  const trigger = useRef<HTMLButtonElement>(null);
  const dialog = useRef<HTMLDialogElement>(null);
  const lifetime = useRef<AbortController | null>(null);
  useNativeViewObscured(!!open, !!engine?.pane);
  useEffect(() => {
    const owner = new AbortController();
    lifetime.current = owner;
    setGrant(null);
    setBusy(false);
    setOpen(null);
    setError("");
    return () => owner.abort();
  }, [scope]);
  useLayoutEffect(() => {
    const popup = dialog.current, anchor = trigger.current;
    if (!open || !popup || !anchor) return;
    if (!popup.open) popup.showModal();
    const position = () => {
      const { right, bottom } = anchor.getBoundingClientRect();
      popup.style.left = Math.max(8, right - popup.offsetWidth) + "px";
      popup.style.top = Math.max(8, Math.min(bottom + 6, innerHeight - popup.offsetHeight - 8)) + "px";
    };
    const resize = new ResizeObserver(position);
    resize.observe(popup);
    position();
    popup.querySelector<HTMLButtonElement>('[aria-checked="true"], [data-cancel]')?.focus({ preventScroll: true });
    window.addEventListener("resize", position);
    return () => { resize.disconnect(); window.removeEventListener("resize", position); };
  }, [open]);
  useEffect(() => {
    if (!personal) return;
    personalBrowserViews.set(threadId, personal.view);
    const request = (action: string) => api("/api/browser/personal", {
      method: "POST", body: JSON.stringify({ botId, threadId, view: personal.view, action }),
    });
    const signal = lifetime.current?.signal;
    const disconnect = () => { void request("disconnect").catch(cause => {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : t("browser.session.expired"));
    }); };
    const timer = setInterval(() => {
      void request("renew").catch(() => {
        if (signal?.aborted || personalBrowserViews.get(threadId) !== personal.view) return;
        setGrant(previous => previous === personal ? null : previous);
        setError(t("browser.session.expired"));
      });
    }, 25_000);
    window.addEventListener("pagehide", disconnect);
    return () => {
      if (personalBrowserViews.get(threadId) === personal.view) personalBrowserViews.delete(threadId);
      clearInterval(timer);
      window.removeEventListener("pagehide", disconnect);
      disconnect();
    };
  }, [personal, botId, threadId]);
  function close() {
    setOpen(null);
    setError("");
    dialog.current?.close();
    trigger.current?.focus({ preventScroll: true });
  }
  async function submit(profile: string | null) {
    const signal = lifetime.current?.signal;
    setBusy(true);
    setError("");
    try {
      const { view } = await api<{ view: string }>("/api/browser/personal", {
        method: "POST", body: JSON.stringify({ botId, threadId, profile, action: "connect" }),
      });
      if (signal?.aborted) {
        await api("/api/browser/personal", { method: "POST", body: JSON.stringify({ botId, threadId, view, action: "disconnect" }) });
        return;
      }
      setReady(false);
      setGrant({ scope, view, profile: profile ?? undefined });
      close();
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }
  const builtIn = t("settings.experimental.browser"), chrome = t("settings.profiles.myChrome");
  const chromeDetail = !personal ? t("browser.session.personal")
    : t(ready ? "browser.session.connected" : "browser.session.authorized");
  const button = canConnect && <button type="button" ref={trigger} aria-haspopup="menu" aria-expanded={!!open}
    className="ml-auto flex shrink-0 items-center gap-1.5 rounded-lg px-2 py-1.5 text-[13px] text-ink hover:bg-inset aria-expanded:bg-inset"
    onKeyDown={event => {
      if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen("menu"); }
    }} onClick={() => setOpen("menu")}>
    {personal ? <Chrome size={16} /> : <AppWindow size={16} />}
    {personal ? chrome : builtIn}<ChevronDown size={14} />
  </button>;
  const notice = local && <>
    {error && !open && <p role="alert" className="text-[12px] text-danger">{error}</p>}
    {canConnect && open && <dialog ref={dialog} role="dialog" aria-label={t(open === "menu" ? "browser.session.choose" : "browser.session.connect")}
      onCancel={event => { event.preventDefault(); if (!busy) close(); }}
      onClick={event => { if (!busy && event.target === event.currentTarget) close(); }}
      className="fixed inset-auto m-0 max-h-[calc(100dvh-16px)] w-[min(312px,calc(100vw-16px))] overflow-auto rounded-xl border border-hairline/50 bg-menu p-0 text-[13px] text-ink shadow-xl backdrop:bg-transparent">
      {open === "menu" ? <div className="p-1.5">
        <div role="menu" aria-label={t("browser.session.choose")} onKeyDown={event => {
          if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
          event.preventDefault();
          const items = event.currentTarget.querySelectorAll<HTMLButtonElement>("button");
          const first = event.key === "Home" || (event.key !== "End" && document.activeElement === items[1]);
          items[first ? 0 : 1]?.focus();
        }}>
          {[false, true].map(mine => {
            const checked = mine === !!personal;
            return <button type="button" key={String(mine)} role="menuitemradio" aria-checked={checked}
              className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left hover:bg-inset focus-visible:bg-inset"
              onClick={() => {
                if (mine && !checked) { setError(""); setOpen("connect"); return; }
                if (!mine && personal) { setReady(false); setGrant(null); }
                close();
              }}>
              {mine ? <Chrome size={18} /> : <AppWindow size={18} />}
              <span className="min-w-0 flex-1">
                <span className="font-medium">{mine ? chrome : builtIn}</span>
                {!mine && <span className="ml-2 rounded bg-accent/10 px-1.5 py-0.5 text-[11px] text-accent">{t("browser.session.default")}</span>}
                <span className="mt-0.5 block text-[12px] text-ink-secondary">{mine ? chromeDetail : t("browser.session.builtIn")}</span>
              </span>
              {checked ? <Check size={17} className="text-accent" /> : mine && <ChevronRight size={16} className="text-ink-secondary" />}
            </button>;
          })}
        </div>
        <div className="mx-2 mt-1 flex items-center gap-2 border-t border-hairline/50 px-1 pb-1.5 pt-2.5 text-[12px] text-ink-secondary">
          <ShieldCheck size={15} className="shrink-0" />{t(personal ? "browser.session.ends" : "browser.session.confirm")}
        </div>
      </div> : <form className="p-4" onSubmit={event => {
        event.preventDefault();
        const profile = new FormData(event.currentTarget).get("profile");
        if (!busy && !bot.busy) void submit(typeof profile === "string" ? profile : profiles[0]?.id ?? null);
      }}>
        <div className="-mx-1.5 -mt-1.5 flex items-center gap-1">
          <button type="button" className={iconButton} aria-label={t("browser.panel.back")} disabled={busy} onClick={() => { setError(""); setOpen("menu"); }}><ArrowLeft size={16} /></button>
          <h2 className="flex-1 text-[15px] font-medium">{t("browser.session.connect")}</h2>
          <button type="button" className={iconButton} aria-label={t("common.close")} disabled={busy} onClick={close}><X size={16} /></button>
        </div>
        <div className="my-3 flex items-center gap-3 rounded-lg bg-inset p-3">
          <Chrome size={19} className="shrink-0" />
          <div className="min-w-0 flex-1">
            {profiles.length > 1 ? <Select name="profile" aria-label={t("browser.panel.profiles")} className="w-full" popup="menu" size="sm" disabled={busy}>
              {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
            </Select> : <div className="break-words font-medium">{profiles[0]?.name ?? t("browser.session.local")}</div>}
            <div className="mt-0.5 text-[12px] text-ink-secondary">{t("browser.session.onlyHere")}</div>
          </div>
        </div>
        <p className="break-words leading-relaxed text-ink-secondary">{t("browser.session.scope", { name: bot.name })}</p>
        {error && <p role="alert" className="mt-2 break-words text-[12px] text-danger">{error}</p>}
        <div className="mt-4 flex flex-wrap justify-end gap-2">
          <button type="button" data-cancel className={link} disabled={busy} onClick={close}>{t("browser.session.cancel")}</button>
          <button className="rounded-lg bg-accent px-3 py-2 text-[13px] text-accent-ink disabled:opacity-50" disabled={busy || bot.busy}>{t("browser.session.allow")}</button>
        </div>
      </form>}
    </dialog>}
  </>;
  return { personal, button, notice, setReady };
}
