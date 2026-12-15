import { useId, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import type { FeedbackLoginState } from "../../../shared/feedback.mjs";

export function WelinkLoginPanel({ state, busy, installing, login, check, cancel, browser, terminal }: { state: FeedbackLoginState; busy: boolean; installing: boolean; login(restart: boolean): void; check(): void; cancel(): void; browser(): void; terminal(): void }) {
  const active = ["requesting", "waiting", "scanned", "verifying"].includes(state.phase);
  const [more, setMore] = useState(false), moreId = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const select = (action: () => void) => { setMore(false); trigger.current?.focus(); action(); };
  return <section className="feedback-login" aria-label={t("welinkLogin.title")}>
    <p className={state.phase === "error" ? "feedback-error" : "feedback-muted"} role={state.phase === "error" ? "alert" : "status"}>{t(`welinkLogin.phase.${state.phase}`)}</p>
    {state.qr && state.phase === "waiting" && <img className="feedback-login-qr" src={state.qr} alt={t("welinkLogin.qrAlt")} />}
    {state.phase !== "ready" && !active && <p className="feedback-hint">{t("welinkLogin.help")}</p>}
    <div className="feedback-login-controls">
      {state.phase !== "ready" && <button type="button" className="ui-button ui-button-sm" disabled={busy || installing || state.phase === "checking"} onClick={active ? check : () => login(state.phase === "error")}>{t(active ? "welinkLogin.check" : "welinkLogin.start")}</button>}
      <button ref={trigger} type="button" className="feedback-login-more" aria-expanded={more} aria-controls={moreId} disabled={installing} onClick={() => setMore(value => !value)}>{t("welinkLogin.more")}</button>
    </div>
    {more && <div id={moreId} className="feedback-login-options" role="group" aria-label={t("welinkLogin.title")}>
      {active && <button type="button" className="ui-button ui-button-sm" disabled={busy || installing} onClick={() => select(() => login(true))}>{t("welinkLogin.restart")}</button>}
      {!active && <button type="button" className="ui-button ui-button-sm" disabled={busy || installing} onClick={() => select(check)}>{t("welinkLogin.check")}</button>}
      {state.url && <button type="button" className="ui-button ui-button-sm" disabled={busy || installing} onClick={() => select(browser)}>{t("welinkLogin.browser")}</button>}
      {state.phase !== "ready" && <button type="button" className="ui-button ui-button-sm" disabled={busy || installing} onClick={() => select(terminal)}>{t("welinkLogin.terminal")}</button>}
      {active && <button type="button" className="ui-button ui-button-sm" disabled={installing} onClick={() => select(cancel)}>{t("welinkLogin.cancel")}</button>}
    </div>}
    {state.phase === "error" && state.message && <details className="feedback-hint"><summary>{t("welinkLogin.details")}</summary><p>{state.message}</p></details>}
  </section>;
}
