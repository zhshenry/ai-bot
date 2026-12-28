import { useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { useNativeViewObscured } from "@/lib/native-view-obscured";
import { api, type Bot, type ConfigStatus } from "@/state/store";
import { personalBrowserViews } from "@/state/personal-browser";
import { Select } from "../Select";

type Connection = { view: string; profile: string };
const link = "shrink-0 rounded-lg px-2 py-1.5 text-[12px] text-accent hover:bg-accent/10 disabled:opacity-50";

export function useBrowserSession(bot: Bot, config: ConfigStatus | null | undefined, visible: boolean) {
  const { id: botId, threadId, browserProfile } = bot;
  const engine = config?.browserEngine;
  const profiles = config?.browserProfiles?.filter(item => item.browser === "chrome") ?? [];
  const local = visible && !!window.ogb && !config?.team && !profiles.some(item => item.id === browserProfile);
  const scope = local ? JSON.stringify([botId, threadId, browserProfile, engine?.engine]) : "";
  const [grant, setGrant] = useState<(Connection & { scope: string }) | null>(null);
  const personal = scope && grant?.scope === scope ? grant : null;
  const [pending, setPending] = useState<{ scope: string; token: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [open, setOpen] = useState(false);
  const [ready, setReady] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const lifetime = useRef<AbortController | null>(null);
  useNativeViewObscured(open, !!engine?.pane);
  useEffect(() => {
    const owner = new AbortController();
    lifetime.current = owner;
    setGrant(null);
    setPending(null);
    setBusy(false);
    setOpen(false);
    setError("");
    return () => owner.abort();
  }, [scope]);
  useEffect(() => {
    if (!scope || personal) return;
    let active = true;
    void api<{ required: boolean; token?: string }>(`/api/browser/account-check?bot=${encodeURIComponent(botId)}`)
      .then(result => { if (active && result?.required && result.token) setPending({ scope, token: result.token }); })
      .catch(() => { if (active) setError(t("browser.session.checkFailed")); });
    return () => { active = false; };
  }, [scope, botId, personal]);
  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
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
  async function submit(profile?: string) {
    const signal = lifetime.current?.signal;
    setBusy(true);
    setError("");
    try {
      if (profile) {
        const { view } = await api<{ view: string }>("/api/browser/personal", {
          method: "POST", body: JSON.stringify({ botId, threadId, profile, action: "connect" }),
        });
        if (signal?.aborted) {
          await api("/api/browser/personal", { method: "POST", body: JSON.stringify({ botId, threadId, view, action: "disconnect" }) });
          return;
        }
        setGrant({ scope, view, profile });
        setOpen(false);
      } else {
        await api("/api/browser/account-check", { method: "POST", body: JSON.stringify({ bot: botId, token: pending?.token }) });
        if (!signal?.aborted) setPending(null);
      }
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : String(cause));
    } finally {
      if (!signal?.aborted) setBusy(false);
    }
  }
  const button = personal
    ? <button className={link} onClick={() => setGrant(null)}>{t("browser.session.disconnect")}</button>
    : local && engine?.myChrome && !engine.myChromeOn && <button className={link} onClick={() => setOpen(true)}>{t("browser.session.connect")}</button>;
  const notice = local && <>
    {!personal && pending?.scope === scope && <div role="status" className="flex items-center gap-1 py-2 text-[12px] text-ink-secondary">
      <span>{t("browser.session.verify")}</span>
      <button className={link} disabled={busy || !ready || bot.busy} onClick={() => void submit()}>{t("browser.session.verified")}</button>
    </div>}
    {error && !open && <p role="alert" className="text-[12px] text-danger">{error}</p>}
    {open && <dialog ref={dialog} onCancel={event => { if (busy) event.preventDefault(); }} onClose={() => setOpen(false)}
      className="m-auto w-[min(380px,calc(100%-32px))] rounded-2xl border border-hairline/50 bg-card p-5 text-ink shadow-xl backdrop:bg-black/30">
      <h2 className="text-[15px] font-medium">{t("browser.session.connect")}</h2>
      <p className="my-3 text-[13px] leading-relaxed text-ink-secondary">{t(profiles.length ? "browser.session.scope" : "browser.session.configure", { name: bot.name })}</p>
      <form onSubmit={event => { event.preventDefault(); void submit(String(new FormData(event.currentTarget).get("profile"))); }}>
        {!!profiles.length && <Select name="profile" aria-label={t("browser.panel.profiles")} className="w-full">
          {profiles.map(profile => <option key={profile.id} value={profile.id}>{profile.name}</option>)}
        </Select>}
        {error && <p role="alert" className="mt-2 text-[12px] text-danger">{error}</p>}
        <div className="mt-4 flex justify-end gap-2">
          <button type="button" className={link} disabled={busy} onClick={() => { setOpen(false); setError(""); }}>{t("browser.session.cancel")}</button>
          {!!profiles.length && <button className="rounded-lg bg-accent px-3 py-2 text-[13px] text-accent-ink disabled:opacity-50" disabled={busy || bot.busy}>{t("browser.session.allow")}</button>}
        </div>
      </form>
    </dialog>}
  </>;
  return { personal, button, notice, setReady };
}
