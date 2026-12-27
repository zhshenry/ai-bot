import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Blocks, Building2, GitBranch, Globe, LoaderCircle, Mail, MessageSquare, Monitor, RefreshCw, Terminal } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import type { BatchUpgradeStatus } from "./BatchUpgrade";
import type { ConnectorUpdateDetailTarget, ConnectorUpdatePreviewItem, ConnectorUpdatesSnapshot } from "@/lib/connector-updates";

export interface SidebarConnectorUpdatePopoverProps {
  id: string;
  open: boolean;
  anchorRef: React.RefObject<HTMLElement | null>;
  placement: "top" | "right";
  snapshot: ConnectorUpdatesSnapshot;
  batchStatus: BatchUpgradeStatus;
  onMouseEnter: () => void;
  onMouseLeave: () => void;
  onFocusCapture?: () => void;
  onBlurCapture?: (event: React.FocusEvent<HTMLDivElement>) => void;
  onClose: (returnFocus?: boolean) => void;
  onRefresh: () => void;
  onOpenUpdates: () => void;
  onOpenAllApps: () => void;
  onOpenDetail: (item: ConnectorUpdatePreviewItem) => void;
  onOpenBatchUpgrade: () => void;
}

const POPOVER_WIDTH = 268;
const COMPACT_POPOVER_WIDTH = 220;
const EDGE_MARGIN = 8;

function itemIcon(kind: ConnectorUpdateDetailTarget["kind"]) {
  switch (kind) {
    case "native": return Terminal;
    case "desktop-app": return Monitor;
    case "hosted": return Globe;
    case "email": return Mail;
    case "codehub": return GitBranch;
    case "messaging": return MessageSquare;
    case "office": return Building2;
    case "dynamic": return Blocks;
  }
}

export function SidebarConnectorUpdatePopover({
  id,
  open,
  anchorRef,
  placement,
  snapshot,
  batchStatus,
  onMouseEnter,
  onMouseLeave,
  onFocusCapture,
  onBlurCapture,
  onClose,
  onRefresh,
  onOpenUpdates,
  onOpenAllApps,
  onOpenDetail,
  onOpenBatchUpgrade,
}: SidebarConnectorUpdatePopoverProps) {
  const popoverRef = useRef<HTMLDivElement>(null);
  const [coords, setCoords] = useState<{ left: number; bottom: number; width: number; bridgeWidth: number }>({
    left: EDGE_MARGIN,
    bottom: 64,
    width: POPOVER_WIDTH,
    bridgeWidth: 16,
  });

  const isUpgrading = batchStatus.running;
  const isOffline = !isUpgrading && snapshot.offline && snapshot.count === 0;
  const isUpToDate = !isUpgrading && !isOffline && snapshot.count === 0;
  const desiredWidth = isUpToDate ? COMPACT_POPOVER_WIDTH : POPOVER_WIDTH;

  useLayoutEffect(() => {
    if (!open || typeof window === "undefined") return;
    const position = () => {
      const anchor = anchorRef.current;
      const viewportW = window.innerWidth || 1280;
      const viewportH = window.innerHeight || 800;
      const width = Math.min(desiredWidth, Math.max(196, viewportW - EDGE_MARGIN * 2));
      if (!anchor) {
        setCoords({ left: EDGE_MARGIN, bottom: 64, width, bridgeWidth: 16 });
        return;
      }
      const rect = anchor.getBoundingClientRect();
      if (placement === "right") {
        const railEdge = anchor.closest("[data-sidebar-rail-footer]")?.getBoundingClientRect().right ?? rect.right;
        const targetLeft = Math.max(rect.right + 12, railEdge + 8);
        const left = Math.min(Math.max(EDGE_MARGIN, targetLeft), Math.max(EDGE_MARGIN, viewportW - width - EDGE_MARGIN));
        const bottom = Math.min(Math.max(EDGE_MARGIN, viewportH - rect.bottom - 4), Math.max(EDGE_MARGIN, viewportH - 120));
        setCoords({ left, bottom, width, bridgeWidth: Math.max(16, Math.ceil(left - rect.right) + 4) });
      } else {
        const left = Math.min(Math.max(EDGE_MARGIN, rect.right - width + 8), Math.max(EDGE_MARGIN, viewportW - width - EDGE_MARGIN));
        const bottom = Math.min(Math.max(EDGE_MARGIN, viewportH - rect.top + 10), Math.max(EDGE_MARGIN, viewportH - 120));
        setCoords({ left, bottom, width, bridgeWidth: 14 });
      }
    };
    position();
    window.addEventListener("resize", position);
    window.addEventListener("scroll", position, true);
    return () => {
      window.removeEventListener("resize", position);
      window.removeEventListener("scroll", position, true);
    };
  }, [open, anchorRef, placement, desiredWidth]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      onClose(true);
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node | null;
      if (!target) return;
      if (popoverRef.current?.contains(target) || anchorRef.current?.contains(target)) return;
      onClose(false);
    };
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [open, onClose, anchorRef]);

  if (!open || typeof document === "undefined") return null;

  const refreshIcon = snapshot.checking
    ? <LoaderCircle size={13} className="animate-spin motion-reduce:animate-none" aria-hidden="true" />
    : <RefreshCw size={13} aria-hidden="true" />;

  const doneCount = batchStatus.done + batchStatus.failed;
  const pct = batchStatus.total > 0 ? Math.min(100, Math.round((doneCount / batchStatus.total) * 100)) : 0;
  const previewItems = snapshot.items.slice(0, 3);
  const remaining = Math.max(0, snapshot.count - previewItems.length);

  return createPortal(
    <div
      ref={popoverRef}
      id={id}
      role="dialog"
      aria-label={t("sidebar.connectorUpdates.popoverAria")}
      data-connector-update-popover={isUpgrading ? "updating" : isOffline ? "offline" : isUpToDate ? "up-to-date" : "updates"}
      data-popover-placement={placement}
      style={{ position: "fixed", left: `${coords.left}px`, bottom: `${coords.bottom}px`, width: `${coords.width}px` }}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      onFocusCapture={onFocusCapture}
      onBlurCapture={onBlurCapture}
      className="animate-pop-in z-[60] flex flex-col gap-1 rounded-2xl border border-hairline bg-menu p-2.5 text-ink shadow-xl"
    >
      <div
        aria-hidden="true"
        style={placement === "right" ? { width: `${coords.bridgeWidth}px`, insetInlineStart: `-${coords.bridgeWidth}px` } : undefined}
        className={placement === "right"
          ? "absolute inset-y-0"
          : "absolute inset-x-0 top-full h-3.5"}
      />

      {isUpgrading ? (
        <>
          <div className="flex items-center justify-between gap-2 px-1 pb-1 pt-0.5">
            <strong className="truncate text-[13px] font-semibold leading-5 text-ink">
              {t("sidebar.connectorUpdates.upgradingTitle")}
            </strong>
            <span className="inline-flex h-[18px] shrink-0 items-center rounded-full bg-accent/[0.13] px-2 text-[11px] font-semibold text-accent-text tabular-nums">
              {doneCount}/{batchStatus.total}
            </span>
          </div>
          <div className="flex flex-col gap-1.5 rounded-[10px] bg-ink/[0.04] px-2.5 py-2">
            <div className="flex items-center justify-between gap-2 text-[12px] leading-4">
              <span className="min-w-0 truncate font-medium text-ink">
                {batchStatus.currentName
                  ? t("sidebar.connectorUpdates.upgradingItem", { name: batchStatus.currentName })
                  : batchStatus.waitingName
                    ? t("sidebar.connectorUpdates.waitingItem", { name: batchStatus.waitingName })
                    : t("sidebar.connectorUpdates.upgradingFinishing")}
              </span>
              <span className="shrink-0 font-semibold text-accent-text tabular-nums">{pct}%</span>
            </div>
            <div className="h-1 overflow-hidden rounded-full bg-ink/10" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}>
              <div className="h-full rounded-full bg-accent transition-[width] duration-200 motion-reduce:transition-none" style={{ width: `${Math.max(pct, 8)}%` }} />
            </div>
            <p className="text-[11px] leading-4 text-ink-tertiary">
              {t("sidebar.connectorUpdates.upgradingNote")}
            </p>
          </div>
          <div className="mt-1 flex items-center gap-1.5 border-t border-edge pt-2">
            <button
              type="button"
              data-connector-update-action="view-progress"
              onClick={onOpenBatchUpgrade}
              className="inline-flex h-[30px] flex-1 items-center justify-center rounded-full bg-ink px-3 text-[12px] font-medium text-app transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {t("sidebar.connectorUpdates.viewProgress")}
            </button>
          </div>
        </>
      ) : isOffline ? (
        <>
          <div className="flex items-center justify-between gap-2 px-1 pb-1 pt-0.5">
            <strong className="truncate text-[13px] font-semibold leading-5 text-ink">
              {t("sidebar.connectorUpdates.appsTitle")}
            </strong>
            <button
              type="button"
              data-connector-update-action="refresh"
              aria-label={t("sidebar.connectorUpdates.refresh")}
              title={t("sidebar.connectorUpdates.refresh")}
              disabled={snapshot.checking}
              onClick={onRefresh}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {refreshIcon}
            </button>
          </div>
          <div role="status" className="rounded-[10px] bg-warning/10 px-2.5 py-2 text-[12px] leading-[17px] text-warning">
            {snapshot.offlineSource === "enterprise" ? t("sidebar.connectorUpdates.enterpriseOffline")
              : snapshot.offlineSource === "public" ? t("sidebar.connectorUpdates.publicOffline")
              : t("sidebar.connectorUpdates.offlineNote")}
          </div>
          <div className="mt-1 flex items-center gap-1.5 border-t border-edge pt-2">
            <button
              type="button"
              data-connector-update-action="retry"
              disabled={snapshot.checking}
              onClick={onRefresh}
              className="inline-flex h-[30px] flex-1 items-center justify-center rounded-full bg-ink/[0.07] px-3 text-[12px] font-medium text-ink transition-colors hover:bg-ink/[0.12] disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {t("sidebar.connectorUpdates.retry")}
            </button>
            <button
              type="button"
              data-connector-update-action="open-apps"
              onClick={onOpenAllApps}
              className="inline-flex h-[30px] flex-1 items-center justify-center rounded-full bg-ink px-3 text-[12px] font-medium text-app transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {t("sidebar.connectorUpdates.openApps")}
            </button>
          </div>
        </>
      ) : isUpToDate ? (
        <>
          <div className="flex items-center justify-between gap-2 px-1 pb-0.5 pt-0.5">
            <strong className="truncate text-[13px] font-semibold leading-5 text-ink">
              {t("sidebar.connectorUpdates.appsTitle")}
            </strong>
            <button
              type="button"
              data-connector-update-action="refresh"
              aria-label={t("sidebar.connectorUpdates.refresh")}
              title={t("sidebar.connectorUpdates.refresh")}
              disabled={snapshot.checking}
              onClick={onRefresh}
              className="inline-flex size-6 shrink-0 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {refreshIcon}
            </button>
          </div>
          <p className="px-1 pb-1 text-[12px] leading-[17px] text-ink-secondary">
            {snapshot.checking ? t("sidebar.connectorUpdates.checking") : t("sidebar.connectorUpdates.upToDateNote")}
          </p>
        </>
      ) : (
        <>
          <div className="flex items-start justify-between gap-2 px-1 pb-1 pt-0.5">
            <div className="flex min-w-0 flex-col">
              <strong className="truncate text-[13px] font-semibold leading-5 text-ink">
                {t("sidebar.connectorUpdates.title")}
              </strong>
              <span className="truncate text-[11px] leading-4 text-ink-tertiary">
                {t("sidebar.connectorUpdates.keepBindings")}
              </span>
            </div>
            <div className="flex shrink-0 items-center gap-1 pt-0.5">
              <span className="inline-flex h-[18px] items-center rounded-full bg-accent/[0.13] px-1.5 text-[11px] font-semibold text-accent-text tabular-nums">
                {t("sidebar.connectorUpdates.countPill", { count: snapshot.count })}
              </span>
              <button
                type="button"
                data-connector-update-action="refresh"
                aria-label={t("sidebar.connectorUpdates.refresh")}
                title={t("sidebar.connectorUpdates.refresh")}
                disabled={snapshot.checking}
                onClick={onRefresh}
                className="inline-flex size-6 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink disabled:opacity-50 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
              >
                {refreshIcon}
              </button>
            </div>
          </div>

          <div className="flex flex-col gap-0.5" data-connector-update-list="">
            {previewItems.map(item => {
              const Icon = itemIcon(item.detailTarget.kind);
              const versionText = item.current
                ? `v${item.current}→${item.version}`
                : `${t("sidebar.connectorUpdates.legacyVersion")}→${item.version}`;
              const warnLabel = item.inUse
                ? t("sidebar.connectorUpdates.inUse")
                : item.addedPermissions
                  ? t("sidebar.connectorUpdates.addedPermissions")
                  : item.reauthorize
                    ? t("sidebar.connectorUpdates.reauthorize")
                    : null;
              const summary = item.changes || t("sidebar.connectorUpdates.defaultChanges");
              return (
                <button
                  key={item.product}
                  type="button"
                  data-connector-update-item={item.id}
                  onClick={() => onOpenDetail(item)}
                  className="flex w-full items-start gap-2.5 rounded-[10px] px-2 py-1.5 text-start transition-colors hover:bg-ink/[0.055] focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus"
                >
                  <span
                    aria-hidden="true"
                    className="mt-0.5 inline-flex size-[26px] shrink-0 items-center justify-center rounded-lg bg-accent/[0.10] text-accent-text"
                  >
                    <Icon size={14} strokeWidth={2} />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                    <span className="flex items-center justify-between gap-1.5">
                      <span className="min-w-0 truncate text-[13px] font-semibold leading-[17px] text-ink">
                        {item.name}
                      </span>
                      <span dir="ltr" className="shrink-0 font-mono text-[11px] font-medium leading-4 text-accent-text tabular-nums">
                        {versionText}
                      </span>
                    </span>
                    <span className="flex min-w-0 items-center gap-1 text-[12px] leading-4 text-ink-secondary">
                      {warnLabel && (
                        <span
                          data-connector-update-tag=""
                          className={cn(
                            "inline-flex h-4 shrink-0 items-center rounded-full bg-warning/[0.14] px-1.5 text-[10px] font-semibold text-warning",
                          )}
                        >
                          {warnLabel}
                        </span>
                      )}
                      {(!item.inUse || item.changes) && (
                        <span className="min-w-0 truncate">{summary}</span>
                      )}
                    </span>
                  </span>
                </button>
              );
            })}
          </div>

          {remaining > 0 && (
            <div data-connector-update-more="" className="px-2 pt-0.5 text-[12px] leading-4 text-ink-tertiary">
              {t("sidebar.connectorUpdates.more", { count: remaining })}
            </div>
          )}

          <div className="mt-1 flex items-center gap-1.5 border-t border-edge pt-2">
            <button
              type="button"
              data-connector-update-action="view-all"
              onClick={onOpenUpdates}
              className="inline-flex h-[30px] flex-1 items-center justify-center rounded-full bg-ink/[0.07] px-3 text-[12px] font-medium text-ink transition-colors hover:bg-ink/[0.12] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {t("sidebar.connectorUpdates.viewAll")}
            </button>
            <button
              type="button"
              data-connector-update-action="update-all"
              onClick={onOpenBatchUpgrade}
              className="inline-flex h-[30px] flex-1 items-center justify-center rounded-full bg-ink px-3 text-[12px] font-medium text-app transition-opacity hover:opacity-90 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-focus"
            >
              {t("sidebar.connectorUpdates.updateAll")}
            </button>
          </div>
        </>
      )}
    </div>,
    document.body,
  );
}
