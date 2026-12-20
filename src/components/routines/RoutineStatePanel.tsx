import { useState } from "react";
import { CalendarDays, ChevronRight, History, RefreshCw, Upload } from "lucide-react";
import { intlLocale, t } from "@/lib/i18n";
import { api } from "@/state/api";

type Checkpoint = { revision: string; updatedAt: number; state: Record<string, unknown>; log: { key: string; data: unknown }[] };
const action = "inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-[12px] font-medium text-accent-text hover:bg-raised disabled:opacity-50";

export function RoutineStatePanel({ id, legacyFiles = [], upgrade }: { id: string; legacyFiles?: string[]; upgrade?: number }) {
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<"import" | "initialize">();
  const reviewing = upgrade !== undefined;
  const [saved, setSaved] = useState<Checkpoint | null | undefined>(reviewing ? null : undefined);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reset, setReset] = useState(false);
  const [files, setFiles] = useState<File[]>([]);
  const request = async (kind: "read" | "import" | "reset" | "initialize") => {
    setBusy(true);
    setError("");
    try {
      let body;
      if (kind === "import") {
        const state = files.find(file => file.name === "state.json" || legacyFiles.includes(file.name) && file.name.endsWith(".json"));
        const alerts = files.find(file => file.name === "alerts.jsonl" || legacyFiles.includes(file.name) && file.name.endsWith(".jsonl"));
        if (!state || files.length !== (alerts ? 2 : 1) || state.size > 131072 || (alerts?.size ?? 0) > 262144) throw new Error();
        body = { action: kind, revision: null, state: await state.text(), alerts: await alerts?.text() ?? "" };
      } else if (kind === "initialize") body = { action: "import", revision: null, state: "{}", alerts: "" };
      else if (kind === "reset") body = { action: kind, revision: saved?.revision };
      const result = await api<{ checkpoint: Checkpoint | null }>("/api/routines/" + id + "/state" + (body && upgrade !== undefined ? "?upgrade=" + upgrade : ""),
        body ? { method: "POST", body: JSON.stringify(body) } : {});
      setSaved(result.checkpoint);
      if (kind !== "read") window.dispatchEvent(new Event("routine-upgrade-changed"));
      setReset(false);
      setFiles([]);
    } catch (cause) {
      const status = (cause as { status?: number }).status;
      setError(status === 409 ? t("routines.state.busy") : status === 403 ? t("routines.state.owner") :
        kind === "import" ? t("routines.state.invalid") : t("routines.state.error"));
    } finally { setBusy(false); }
  };

  if (reviewing && !choice) return <div className="divide-y divide-hairline/40 overflow-hidden rounded-2xl border border-hairline/50">
    {([
      ["import", History, t("routines.upgrade.reuse"), t("routines.upgrade.reuseHint")],
      ["initialize", CalendarDays, t("routines.upgrade.initialize"), t("routines.upgrade.risk")],
    ] as const).map(([kind, Icon, label, hint]) => (
      <button key={kind} type="button" onClick={() => setChoice(kind)}
        className="flex w-full items-center gap-3 px-4 py-2.5 text-start hover:bg-raised focus-visible:-outline-offset-2">
        <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-accent/10 text-accent-text"><Icon size={18} /></span>
        <span className="flex-1">
          <span className="block text-[14px] font-semibold">{label}</span>
          <span className="mt-0.5 block text-[12px] leading-relaxed text-ink-secondary">{hint}</span>
        </span>
        <ChevronRight size={16} className="shrink-0 text-ink-secondary" />
      </button>
    ))}
  </div>;

  const controls = <>
    {error && <p role="alert" className="text-[12px] text-danger">{error}</p>}
    <div className="flex flex-wrap items-center gap-1">
      {reset || files.length || choice === "initialize" ? <>
        <button type="button" className={action} disabled={busy} onClick={() => { setFiles([]); setReset(false); setChoice(undefined); setError(""); }}>{t("common.cancel")}</button>
        <button type="button" className={action + (reset ? " text-danger" : "")} disabled={busy} onClick={() => void request(reset ? "reset" : choice ?? "import")}>
          {reset ? t("routines.state.confirm") : choice === "initialize" ? t("routines.upgrade.start") : t("routines.state.import", { count: files.length })}
        </button>
      </> : <>
        {!reviewing && <button type="button" className={action} disabled={busy} onClick={() => void request("read")}><RefreshCw size={13} className={busy ? "animate-spin" : ""}/>{t("routines.state.refresh")}</button>}
        {saved === null && <label className={reviewing ? "inline-flex min-h-9 cursor-pointer items-center gap-1.5 rounded-full bg-accent px-3 font-medium text-accent-ink focus-within:ring-2" : action + " cursor-pointer focus-within:ring-1"}>
          <Upload size={13}/>{t("routines.state.select")}
          <input className="sr-only" type="file" multiple accept=".json,.jsonl" disabled={busy} onChange={event => { setFiles(Array.from(event.target.files ?? [])); setError(""); }} />
        </label>}
        {reviewing && <button type="button" className={action} disabled={busy} onClick={() => setChoice(undefined)}>{t("common.cancel")}</button>}
        {!reviewing && saved && <button type="button" disabled={busy} onClick={() => setReset(true)} className="ml-auto rounded-lg px-2 py-1.5 text-[12px] text-danger hover:bg-danger/10">{t("routines.state.reset")}</button>}
      </>}
    </div>
  </>;

  if (reviewing) return <div className="space-y-2 rounded-xl bg-inset p-3">
    <p className="font-semibold">{choice === "import" ? t("routines.upgrade.reuse") : t("routines.upgrade.initialize")}</p>
    <p className="leading-relaxed text-ink-secondary [overflow-wrap:anywhere]">
      {choice === "import" ? t("routines.upgrade.import", { files: legacyFiles.join(", ") }) : t("routines.upgrade.risk")}
    </p>
    {files.length > 0 && <p className="[overflow-wrap:anywhere]">{files.map(file => file.name).join(", ")}</p>}
    {controls}
  </div>;

  return <section className="rounded-xl border border-hairline/40 text-[13px]">
    <button type="button" className="flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2.5 text-left font-medium text-ink hover:bg-raised/60"
      aria-expanded={open} onClick={() => {
        if (!open && !busy) { setSaved(undefined); void request("read"); }
        setOpen(!open); setFiles([]); setReset(false);
      }}>
      {t("routines.state.title")}<ChevronRight size={15} className={open ? "rotate-90" : ""} />
    </button>
    {open && <div className="space-y-2 px-3 pb-3">
      <p className="text-[12px] leading-relaxed text-ink-secondary">{t("routines.state.hint")}</p>
      {saved && <>
        <div className="flex items-center justify-between gap-1 text-[12px] text-ink-secondary">
          <span>{new Date(saved.updatedAt).toLocaleString(intlLocale())}</span>
          <span>{t("routines.state.records", { count: saved.log.length })}</span>
        </div>
        <pre className="max-h-44 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-inset p-2 text-[11px] text-ink" dir="auto">{JSON.stringify({ state: saved.state, log: saved.log }, null, 2)}</pre>
      </>}
      {saved === null && <p className="text-[12px] text-ink-secondary">{t("routines.state.empty")}</p>}
      {reset && <p className="text-[12px] text-danger">{t("routines.state.warning")}</p>}
      {controls}
    </div>}
  </section>;
}
