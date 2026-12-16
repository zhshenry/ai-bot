import { useEffect, useRef, useState } from "react";
import { AlertCircle, CheckCircle2, Clock, Loader2, RefreshCw, Search, XCircle } from "lucide-react";
import type { WelinkSendReceipt } from "../../shared/welink-send";
import { api } from "@/state/api";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export function useSendReceipt(url?: string) {
  const [receipt, setReceipt] = useState<WelinkSendReceipt>();
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [revision, refresh] = useState(0);
  const check = useRef<AbortController | null>(null);
  useEffect(() => {
    if (!url) return;
    const abort = new AbortController();
    let timer: ReturnType<typeof setTimeout>, attempts = 0;
    setFailed(false);
    setReceipt(undefined);
    const read = async () => {
      try {
        const next = await api<WelinkSendReceipt>(url, { signal: abort.signal, background: true });
        if (abort.signal.aborted) return;
        setReceipt(next);
        if (next.state !== "sending") return;
      } catch {
        if (abort.signal.aborted) return;
        if (attempts >= 3) { setFailed(true); return; }
      }
      if (attempts++ < 35) timer = setTimeout(read, attempts < 4 ? 400 : 2000);
      else setFailed(true);
    };
    void read();
    return () => { abort.abort(); clearTimeout(timer); check.current?.abort(); check.current = null; };
  }, [url, revision]);

  async function recheck() {
    if (!url || check.current) return;
    if (failed) { refresh(n => n + 1); return; }
    if (receipt?.state !== "unknown") return;
    const abort = new AbortController();
    check.current = abort;
    setChecking(true);
    try {
      const next = await api<WelinkSendReceipt>(url, { method: "POST", signal: abort.signal });
      if (!abort.signal.aborted) setReceipt(next);
    } catch {
      if (!abort.signal.aborted) setReceipt({ ...receipt, observation: "unavailable" });
    } finally {
      if (check.current === abort) { check.current = null; setChecking(false); }
    }
  }
  return { receipt, failed, checking, recheck };
}

function status({ receipt, checking, failed }: ReturnType<typeof useSendReceipt>) {
  if (failed) return [Clock, "text-warning", t("communication.sendUnavailableReceipt")] as const;
  if (checking) return [Loader2, "text-ink-secondary", t("communication.sendChecking")] as const;
  switch (receipt?.state) {
    case "cli_reported_success": return [CheckCircle2, "text-success", t("communication.sendSuccess")] as const;
    case "rejected": return [XCircle, "text-danger", t("communication.sendRejected")] as const;
    case "not_started": return [AlertCircle, "text-warning", t("communication.notStarted"), t(receipt.duplicate ? "communication.sendDuplicate" : "communication.sendPreflight")] as const;
    case "unknown":
      if (receipt.observation === "matched") return [Search, "text-accent", t("communication.sendMatched"), t("communication.sendWeak")] as const;
      if (receipt.observation === "missing") return [Clock, "text-warning", t("communication.sendMissing"), t("communication.sendDelayed")] as const;
      return [Clock, "text-warning", t("communication.sendUnknown"), t(receipt.observation === "unavailable" ? "communication.sendUnavailableHistory" : "communication.sendUnclear")] as const;
    default: return [Loader2, "text-ink-secondary", t("communication.sending")] as const;
  }
}

export function WeLinkSendStatus(props: ReturnType<typeof useSendReceipt>) {
  const { receipt, failed, checking, recheck } = props;
  const [Icon, color, title, detail] = status(props);
  const showTime = !failed && !checking && receipt && (receipt.state === "cli_reported_success" || receipt.state === "rejected" || receipt.observation === "matched");
  const retry = failed || receipt?.state === "unknown" && receipt.observation !== "matched";
  return <div role="status" className="flex flex-wrap items-center gap-2 pt-1">
    <div className="min-w-0 flex-1 basis-48">
      <div className={cn("flex items-start gap-2 text-[14px] font-semibold", color)}>
        <Icon size={17} aria-hidden="true" className={cn("mt-0.5 shrink-0", Icon === Loader2 && "motion-safe:animate-spin")} />{title}
      </div>
      {(showTime || detail) && <p className="mt-1 ps-[25px]">{[showTime && new Date(receipt.checkedAt ?? receipt.time).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", hour12: false }), detail].filter(Boolean).join(" · ")}</p>}
    </div>
    {retry && <button type="button" disabled={checking} onClick={recheck} className="ms-auto inline-flex min-h-9 items-center gap-1.5 rounded-full bg-ink/5 px-3 text-[14px] text-ink hover:bg-ink/10 focus-visible:ring-2 focus-visible:ring-focus disabled:opacity-50">
      <RefreshCw size={15} aria-hidden="true" />{t(failed ? "communication.sendRefresh" : "communication.sendCheck")}
    </button>}
  </div>;
}
