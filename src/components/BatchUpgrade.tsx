import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { Check, LoaderCircle, X } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { api, ApiError } from "@/state/api";
import { isEnterpriseConnectorId, type ConnectorPackageStatus, type ConnectorPlan } from "../../shared/connector-packages";
import { permissions, problemMessage, size } from "./ConnectorPackage";

export interface UpgradeTarget {
  id: string; product: string; name: string; version: string; current?: string;
  hosted?: boolean; digest?: string; reauthorize?: boolean; addedCapabilities?: readonly string[];
}

type Plan = ConnectorPlan & { origins?: string[]; reauthorize?: boolean; addedCapabilities?: readonly string[] };
type Row = UpgradeTarget & {
  plan?: Plan; selected: boolean; approveAdded?: boolean;
  error?: LocaleKey; done?: boolean; waiting?: boolean; running?: boolean;
};
type Stage = "checking" | "review" | "running" | "result";
const path = (row: UpgradeTarget) => row.digest ? "/api/managed-apps" : "/api/connector-packages/" + row.id;
const enterprise = (row: UpgradeTarget) => row.digest ? row.id.startsWith("enterprise:") : isEnterpriseConnectorId(row.id);
const failure = (error: unknown) => problemMessage(error instanceof ApiError ? error.body?.problem : undefined, "package.failed");
const matches = (a: UpgradeTarget, b: UpgradeTarget) => a.id === b.id && a.current === b.current && a.version === b.version && a.digest === b.digest;

export interface BatchUpgradeStatus {
  active: boolean;
  running: boolean;
  total: number;
  done: number;
  failed: number;
  currentName?: string;
  waitingName?: string;
}

const IDLE_BATCH_STATUS: BatchUpgradeStatus = { active: false, running: false, total: 0, done: 0, failed: 0 };

type Batch = { controller: AbortController; rows: Row[]; running: boolean };
let batch: Batch | undefined;
let batchStatusSnapshot: BatchUpgradeStatus = IDLE_BATCH_STATUS;
const listeners = new Set<() => void>();
function computeBatchStatus(current?: Batch): BatchUpgradeStatus {
  if (!current || !current.rows.length) return IDLE_BATCH_STATUS;
  return {
    active: true,
    running: current.running,
    total: current.rows.length,
    done: current.rows.filter(row => row.done).length,
    failed: current.rows.filter(row => row.error).length,
    currentName: current.rows.find(row => row.running)?.name,
    waitingName: current.rows.find(row => row.waiting)?.name,
  };
}
function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
function publish(next?: Batch) {
  batch = next;
  batchStatusSnapshot = computeBatchStatus(next);
  for (const listener of listeners) listener();
}

export function subscribeBatchUpgrade(listener: () => void): () => void {
  return subscribe(listener);
}

export function getBatchUpgradeStatus(): BatchUpgradeStatus {
  return batchStatusSnapshot;
}

export function useBatchUpgradeStatus(): BatchUpgradeStatus {
  return useSyncExternalStore(subscribe, getBatchUpgradeStatus, getBatchUpgradeStatus);
}

function release(rows: Row[]) {
  for (const row of rows) {
    if (!row.plan || row.done || row.digest) continue;
    void api(path(row), { method: "POST", body: JSON.stringify({ action: "cancel", token: row.plan.token }) }).catch(() => {});
  }
}

async function preview(target: UpgradeTarget, signal: AbortSignal): Promise<Row> {
  const row = { ...target, selected: false };
  try {
    const plan = await api<Plan>(path(target), { method: "POST", signal, timeoutMs: 45000,
      body: JSON.stringify({ action: "prepare", ...(target.digest
        ? { key: target.id, digest: target.digest, batch: true, reauthorize: !!target.reauthorize } : { expectedVersion: target.current ?? null }) }) });
    if (!plan.token || plan.version !== row.version || signal.aborted) {
      release([{ ...row, plan }]);
      return { ...row, error: "package.batchChanged" };
    }
    const reauthorize = plan.reauthorize ?? target.reauthorize;
    return { ...row, reauthorize, addedCapabilities: plan.addedCapabilities ?? target.addedCapabilities,
      selected: !reauthorize && !plan.origins?.some(url => url.startsWith("http:")), plan };
  } catch (error) { return { ...row, error: failure(error) }; }
}

export function useBatchUpgrade(targets: UpgradeTarget[], record: (id: string, state: ConnectorPackageStatus) => void, refreshApps: () => void) {
  const job = useSyncExternalStore(subscribe, () => batch);
  const [draft, setRows] = useState<Row[]>([]);
  const [phase, setStage] = useState<Stage>("checking");
  const rows = job?.rows ?? draft;
  const stage = job ? job.running ? "running" : "result" : phase;
  const [open, setOpen] = useState(false);
  const active = useRef<AbortController | null>(null);
  const latest = useRef(targets);
  latest.current = targets;
  const previewRows = useRef<Row[]>([]);
  useEffect(() => () => {
    active.current?.abort();
    release(previewRows.current);
  }, []);
  const notified = useRef(job);
  useEffect(() => {
    if (job && notified.current !== job && !job.running) refreshApps();
    notified.current = job;
  }, [job, refreshApps]);
  const count = new Set(targets.map(row => row.product)).size;
  const done = rows.filter(row => row.done).length;
  const errors = rows.filter(row => row.error);
  const change = (id: string, fields: Partial<Row>) =>
    setRows(current => current.map(row => row.id === id ? { ...row, ...fields } : row));

  async function start(items: UpgradeTarget[]) {
    if (active.current || batch?.running) return;
    publish();
    const controller = active.current = new AbortController();
    setStage("checking");
    setOpen(true);
    setRows(items.map(item => ({ ...item, selected: false })));
    const result = await Promise.all(items.map(item => preview(item, controller.signal)));
    if (controller.signal.aborted) { release(result); return; }
    previewRows.current = result;
    setRows(result);
    setStage(result.some(row => row.plan) ? "review" : "result");
    active.current = null;
  }

  async function confirm() {
    if (active.current || stage !== "review") return;
    const queue = rows.filter(row => row.selected && row.plan).sort((a, b) => Number(!!b.digest) - Number(!!a.digest));
    if (!queue.length) return;
    if (batch) return;
    release(rows.filter(row => !row.selected));
    previewRows.current = [];
    const controller = new AbortController();
    const { signal } = controller;
    publish({ controller, running: true, rows: rows.filter(row => row.selected || row.error) });
    setRows([]);
    const change = (id: string, fields: Partial<Row>) => {
      if (batch?.controller === controller) publish({ ...batch, rows: batch.rows.map(row => row.id === id ? { ...row, ...fields } : row) });
    };
    const waiting = new Set<string>();
    while (queue.length && !signal.aborted) {
      const row = queue.shift()!;
      try {
        if (!latest.current.some(item => matches(row, item))) {
          change(row.id, { error: "package.batchChanged", waiting: false });
          continue;
        }
        if (!row.digest) {
          const local = await api<ConnectorPackageStatus>(path(row) + "/local", { background: true, signal, timeoutMs: 15000 });
          if (signal.aborted) return;
          if (local.inUse) {
            change(row.id, { waiting: true });
            queue.push(row);
            waiting.add(row.id);
            if (queue.every(item => waiting.has(item.id))) {
              await new Promise(resolve => setTimeout(resolve, 2000));
              waiting.clear();
            }
            continue;
          }
          if (!local.configured || local.removed || local.installed?.version !== row.current
            || local.installed && (!local.installed.enabled || local.installed.revoked)) {
            change(row.id, { error: "package.batchChanged", waiting: false });
            continue;
          }
        }
        change(row.id, { running: true, waiting: false, plan: undefined });
        const result = await api<ConnectorPackageStatus>(path(row), { method: "POST", signal,
          body: JSON.stringify({ action: "install", token: row.plan!.token,
            ...(row.digest ? { key: row.id, digest: row.digest, batch: true, reauthorize: !!row.reauthorize } : row.current && row.approveAdded ? { approveAdded: true } : {}) }) });
        if (signal.aborted) return;
        if (!row.digest) {
          record(row.id, result);
          if (result.installed?.version !== row.version || !result.installed.enabled || result.installed.revoked) {
            change(row.id, { running: false, error: "package.batchChanged" });
            continue;
          }
        }
        change(row.id, { running: false, done: true });
      } catch (error) {
        if (!signal.aborted) change(row.id, { running: false, waiting: false, error: failure(error) });
      }
    }
    finish(controller);
  }
  function finish(controller: AbortController) {
    if (batch?.controller !== controller) return;
    release(batch.rows);
    publish({ controller, running: false, rows: batch.rows.map(row => ({ ...row, plan: undefined })) });
  }

  function close() {
    setOpen(false);
    if (stage === "running") return;
    if (batch) publish();
    release(previewRows.current);
    previewRows.current = [];
    active.current?.abort();
    active.current = null;
    setRows([]);
  }
  const progress = t("package.batchProgress", { done: done + errors.length, total: rows.length });
  const summary = [done && t("package.batchDone", { count: done }), errors.length && t("package.batchFailed", { count: errors.length })].filter(Boolean).join(" · ");
  const label = stage === "running" ? progress : stage === "result" && rows.length ? summary : t("package.batch", { count });
  const retry = errors.map(row => latest.current.find(item => item.id === row.id)).filter((item): item is UpgradeTarget => !!item);
  return {
    open: () => {
      if (rows.length) setOpen(true);
      else if (targets.length) void start(targets);
    },
    hasJob: rows.length > 0,
    button: count || rows.length ? <button type="button" data-batch-upgrade="" className="ui-button ui-button-sm ui-button-pill ui-button-primary"
      onClick={() => rows.length ? setOpen(true) : void start(targets)}>
      {stage === "running" && <LoaderCircle size={15} className="animate-spin" />}
      {label}
    </button> : null,
    dialog: open && <UpgradeDialog {...{ stage, rows, progress, summary, change, close, confirm }}
      retry={retry.length ? () => void start(retry) : undefined} stop={() => {
        if (!batch) return;
        batch.controller.abort();
        release(batch.rows);
        publish();
        refreshApps();
        setOpen(false);
      }} />,
  };
}

function UpgradeDialog({ stage, rows, progress, summary, change, close, confirm, retry, stop }: {
  stage: Stage; rows: Row[]; progress: string; summary: string;
  change(id: string, fields: Partial<Row>): void; close(): void; confirm(): void; retry?: () => void; stop(): void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  useModalDialog(ref, close);
  useEffect(() => {
    const dialog = ref.current;
    if (dialog && (dialog === document.activeElement || !dialog.contains(document.activeElement))) dialog.querySelector<HTMLButtonElement>("header button")?.focus();
  }, [stage]);
  const selected = rows.filter(row => row.selected);
  const review = stage === "review";
  return createPortal(<div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/45 p-4"
    onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
    <div ref={ref} role="dialog" tabIndex={-1} data-upgrade-dialog="" data-look="dialog" aria-modal="true" aria-labelledby="upgrade-title"
      className="ui-modal flex max-h-[90dvh] w-full max-w-[500px] flex-col overflow-hidden rounded-2xl border border-hairline bg-panel text-ink shadow-2xl">
      <header className="flex items-center justify-between gap-2 px-5 pt-4">
        <h3 id="upgrade-title" className="text-[16px] font-semibold">{t("package.batchTitle")}</h3>
        <button className="ui-icon-button" type="button" aria-label={t("common.close")} onClick={close}><X size={16} /></button>
      </header>
      <div className="min-h-0 space-y-3 overflow-y-auto px-5 py-4 text-[13px] leading-5 text-ink-secondary [overflow-wrap:anywhere]">
        <p role="status">{review ? t("package.batchNote") : stage === "checking" ? t("common.checking") : stage === "running" ? progress : summary}</p>
        {stage !== "checking" && <div className="divide-y divide-hairline rounded-xl border border-hairline bg-menu px-3">
          {rows.map(row => <div data-upgrade-id={row.id} className="space-y-1 py-3" key={row.id}>
            <label className="flex items-center gap-2">
              {review && row.plan && <input type="checkbox" checked={row.selected}
                onChange={e => change(row.id, { selected: e.target.checked, approveAdded: false })} />}
              {row.done && <Check size={15} className="text-success" aria-label={t("common.done")} />}
              {row.running && <LoaderCircle size={15} className="animate-spin" />}
              <span className="min-w-0 flex-1 font-medium text-ink">{row.name}</span>
              <span className="text-end tabular-nums">{row.current ? "v" + row.current : t("package.legacy")} → v{row.version}</span>
            </label>
            {row.error && <p role="alert" className="text-danger">{t(row.error)}</p>}
            {row.waiting && <p>{t("package.batchWaiting")}</p>}
            {!!row.addedCapabilities?.length && <p className="text-ink-secondary">{t("managed.added")} · {row.addedCapabilities.join(", ")}</p>}
            {review && row.plan?.origins?.some(url => url.startsWith("http:")) && <p className="text-warning">{t("managed.http")}</p>}
            {(review || row.done) && row.reauthorize && <p className="text-warning">{t("package.batchAgain")}</p>}
            {(review || row.done) && row.hosted && !row.current && <p>{t("package.batchBind")}</p>}
            {review && row.plan && <div className="space-y-1 ps-5">
              <details>
                <summary className="cursor-pointer text-[12px]">{t(enterprise(row) ? "managed.enterprise" : "managed.public")} · {size(row.plan.bytes)} · {t("package.permissions")}</summary>
                {!enterprise(row) && row.plan.source && <p>{row.plan.source}</p>}
                <p>{row.plan.changes}</p>
                {row.plan.origins?.map(url => <p key={url} className="break-all">{url}</p>)}
                {!!row.plan.permissions?.length && <p>{permissions(row.plan.permissions)}</p>}
                {row.plan.dependencies?.map(dep => <p key={dep.name}>{dep.name} {dep.version} · {dep.source} · {dep.reused ? t("package.reuse") : size(dep.bytes)}</p>)}
              </details>
              {row.current && !!row.plan.addedPermissions?.length && <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" disabled={!row.selected} checked={!!row.approveAdded} onChange={e => change(row.id, { approveAdded: e.target.checked })} />
                <span>{t("package.newPermissions")} · {permissions(row.plan.addedPermissions)}</span>
              </label>}
            </div>}
          </div>)}
        </div>}
        {review && <p>{t("package.total")} · {size(selected.reduce((total, row) => total + (row.plan?.bytes ?? 0), 0))}</p>}
      </div>
      <footer className="flex flex-wrap items-center justify-end gap-2 border-t border-hairline px-5 py-3">
        {stage === "running" && <button type="button" className="ui-button ui-button-secondary" onClick={stop}>{t("common.cancel")}</button>}
        <button type="button" className="ui-button ui-button-secondary" onClick={close}>{t(stage === "running" ? "package.batchHide" : stage === "result" ? "common.done" : "common.cancel")}</button>
        {review && <button type="button" data-upgrade-confirm="" className="ui-button ui-button-primary" disabled={!selected.length} onClick={confirm}>
          {t("package.batchConfirm", { count: selected.length })}</button>}
        {stage === "result" && retry && <button type="button" data-upgrade-retry="" className="ui-button ui-button-primary" onClick={retry}>{t("package.batchRetry")}</button>}
      </footer>
    </div>
  </div>, document.body);
}
