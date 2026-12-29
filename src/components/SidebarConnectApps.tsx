import { useCallback, useEffect, useId, useRef, useState } from "react";
import { Grid2X2Plus, LoaderCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import {
  clearPendingPluginsIntent,
  refreshConnectorUpdates,
  setPendingPluginsIntent,
  useConnectorUpdates,
  useConnectorUpdatesMonitor,
  type ConnectorUpdatePreviewItem,
} from "@/lib/connector-updates";
import { useBatchUpgradeStatus } from "./BatchUpgrade";
import { ELEVATED_CONTROL, ELEVATED_HOVER } from "./elevated";
import { SidebarConnectorUpdatePopover } from "./SidebarConnectorUpdatePopover";
import { SIMPLE_TOP_BUTTON } from "./SidebarSimpleTop";

const HOVER_OPEN_DELAY_MS = 180;
const HOVER_CLOSE_DELAY_MS = 220;

let appLogos: HTMLImageElement[] | undefined;
function prepareAppLogos() {
  appLogos ??= [
    "weixin.png", "qq.png", "feishu.png", "gmail.png", "codeai.svg", "officeace.png", "workbuddy.png",
    "trae-cn.png", "qoder-cn.png", "github.png", "tmeet.jpg", "amap.jpg", "didi.jpg", "mcdonalds.png", "luckin.ico",
  ].map(file => {
    const image = new Image();
    image.fetchPriority = "low";
    image.src = `/app-logos/${file}`;
    return image;
  });
}

const BLUE_RING_UPDATES =
  "ring-0! text-accent-text hover:text-accent-text shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-accent)_72%,transparent),0_0_0_3px_color-mix(in_srgb,var(--color-accent)_10%,transparent)] hover:bg-[color-mix(in_srgb,var(--color-accent)_8%,var(--color-menu))] hover:shadow-[inset_0_0_0_1.5px_var(--color-accent),0_0_0_3px_color-mix(in_srgb,var(--color-accent)_16%,transparent)] aria-expanded:bg-[color-mix(in_srgb,var(--color-accent)_8%,var(--color-menu))] aria-expanded:shadow-[inset_0_0_0_1.5px_var(--color-accent),0_0_0_3px_color-mix(in_srgb,var(--color-accent)_16%,transparent)]";

const BLUE_RING_UPDATING =
  "ring-0! text-accent-text hover:text-accent-text shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-accent)_60%,transparent),0_0_0_3px_color-mix(in_srgb,var(--color-accent)_10%,transparent)]";

export function SidebarConnectApps({ circle = false, rail = false }: { circle?: boolean; rail?: boolean }) {
  const { state, dispatch } = useStore();
  const snapshot = useConnectorUpdates();
  const batchStatus = useBatchUpgradeStatus();
  const popoverId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const openTimerRef = useRef<number | null>(null);
  const closeTimerRef = useRef<number | null>(null);
  const pointerInitiatedRef = useRef(false);
  const suppressNextFocusOpenRef = useRef(false);
  const lastPointerTypeRef = useRef<string>("mouse");
  const [previewRequested, setPreviewRequested] = useState(false);

  const messaging = !state.config?.team && (typeof window === "undefined" || window.ogb?.remoteClient?.active !== true);
  useConnectorUpdatesMonitor({
    enabled: state.connected === true,
    instances: state.instances,
    messaging,
  });

  const isUpgrading = batchStatus.running;
  const hasUpdates = !isUpgrading && snapshot.count > 0;
  const canShowPopover = circle && (isUpgrading || hasUpdates);
  const popoverOpen = canShowPopover && previewRequested;
  const badgeText = snapshot.count > 9 ? "9+" : String(snapshot.count);

  const clearTimers = useCallback(() => {
    if (openTimerRef.current !== null) {
      window.clearTimeout(openTimerRef.current);
      openTimerRef.current = null;
    }
    if (closeTimerRef.current !== null) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
  }, []);

  const closePopover = useCallback((returnFocus = false) => {
    clearTimers();
    setPreviewRequested(false);
    if (returnFocus) {
      suppressNextFocusOpenRef.current = true;
      triggerRef.current?.focus();
    }
  }, [clearTimers]);

  const scheduleOpen = useCallback(() => {
    if (!canShowPopover || lastPointerTypeRef.current === "touch") return;
    clearTimers();
    openTimerRef.current = window.setTimeout(() => {
      openTimerRef.current = null;
      setPreviewRequested(true);
    }, HOVER_OPEN_DELAY_MS);
  }, [canShowPopover, clearTimers]);

  const scheduleClose = useCallback(() => {
    clearTimers();
    closeTimerRef.current = window.setTimeout(() => {
      closeTimerRef.current = null;
      setPreviewRequested(false);
    }, HOVER_CLOSE_DELAY_MS);
  }, [clearTimers]);

  useEffect(() => clearTimers, [clearTimers]);
  useEffect(() => {
    if (state.pluginsOpen || !canShowPopover) {
      clearTimers();
      setPreviewRequested(false);
    }
  }, [state.pluginsOpen, canShowPopover, clearTimers]);

  const openAllApps = useCallback(() => {
    closePopover(false);
    clearPendingPluginsIntent();
    dispatch({ type: "togglePlugins", open: true });
  }, [closePopover, dispatch]);

  const openUpdatesList = useCallback(() => {
    closePopover(false);
    setPendingPluginsIntent({ filter: "updates" });
    dispatch({ type: "togglePlugins", open: true, surface: "apps" });
  }, [closePopover, dispatch]);

  const openDetail = useCallback((item: ConnectorUpdatePreviewItem) => {
    closePopover(false);
    setPendingPluginsIntent({ filter: "updates", detailTarget: item.detailTarget });
    dispatch({ type: "togglePlugins", open: true, surface: "apps" });
  }, [closePopover, dispatch]);

  const openBatchUpgrade = useCallback(() => {
    closePopover(false);
    setPendingPluginsIntent({ filter: "updates", openBatchUpgrade: true });
    dispatch({ type: "togglePlugins", open: true, surface: "apps" });
  }, [closePopover, dispatch]);

  const handleTriggerClick = () => {
    pointerInitiatedRef.current = false;
    if (isUpgrading) {
      openBatchUpgrade();
      return;
    }
    if (hasUpdates) {
      openUpdatesList();
      return;
    }
    openAllApps();
  };

  const label = t("sidebar.connectApps");
  const ariaLabel = !circle
    ? undefined
    : isUpgrading
      ? t("sidebar.connectorUpdates.ariaUpdating", { label, done: batchStatus.done + batchStatus.failed, total: batchStatus.total })
      : hasUpdates
        ? t("sidebar.connectorUpdates.ariaCount", { label, count: snapshot.count })
        : label;
  const nativeTitle = circle && !canShowPopover && !snapshot.supported && !snapshot.checking ? label : undefined;

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        data-tour="nav-apps"
        data-sidebar-nav="apps"
        data-apps-update-state={isUpgrading ? "updating" : hasUpdates ? "updates" : "idle"}
        aria-pressed={state.pluginsOpen}
        aria-label={ariaLabel}
        aria-expanded={canShowPopover ? popoverOpen : undefined}
        aria-controls={popoverOpen ? popoverId : undefined}
        title={nativeTitle}
        onPointerDown={(event) => {
          pointerInitiatedRef.current = true;
          lastPointerTypeRef.current = event.pointerType;
          window.setTimeout(() => { pointerInitiatedRef.current = false; }, 0);
        }}
        onPointerEnter={(event) => {
          prepareAppLogos();
          lastPointerTypeRef.current = event.pointerType;
          if (event.pointerType !== "touch") scheduleOpen();
        }}
        onPointerLeave={(event) => {
          if (event.pointerType !== "touch") scheduleClose();
        }}
        onFocus={() => {
          prepareAppLogos();
          if (suppressNextFocusOpenRef.current) {
            suppressNextFocusOpenRef.current = false;
            return;
          }
          if (!canShowPopover || pointerInitiatedRef.current) return;
          clearTimers();
          setPreviewRequested(true);
        }}
        onBlur={(event) => {
          const next = event.relatedTarget as Node | null;
          if (next && (event.currentTarget.contains(next) || document.getElementById(popoverId)?.contains(next))) return;
          scheduleClose();
        }}
        onClick={handleTriggerClick}
        className={circle
          ? cn(
            SIMPLE_TOP_BUTTON,
            "relative bg-menu",
            isUpgrading ? BLUE_RING_UPDATING : hasUpdates ? BLUE_RING_UPDATES : undefined,
          )
          : cn(
            "group/apps flex h-9 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-full pl-4 pr-3 text-[14px] font-medium leading-5 text-ink",
            ELEVATED_CONTROL,
            ELEVATED_HOVER,
            "bg-menu",
          )}
      >
        <Grid2X2Plus size={16} aria-hidden="true" />
        {!circle && <span data-apps-label="" className="shrink-0 whitespace-nowrap">{label}</span>}
        {!circle && hasUpdates && (
          <span
            aria-hidden="true"
            data-apps-update-badge="count"
            className="inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold leading-4 text-accent-ink tabular-nums"
          >
            {badgeText}
          </span>
        )}
        {circle && isUpgrading && (
          <span
            aria-hidden="true"
            data-apps-update-badge="updating"
            className="pointer-events-none absolute -right-[3px] -top-[3px] inline-flex size-[17px] items-center justify-center rounded-full bg-menu text-accent-text shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-accent)_45%,transparent),0_0_0_2px_var(--color-panel)]"
          >
            <LoaderCircle size={10} strokeWidth={2.4} className="animate-spin motion-reduce:animate-none" />
          </span>
        )}
        {circle && hasUpdates && (
          <span
            aria-hidden="true"
            data-apps-update-badge="count"
            className="pointer-events-none absolute -right-[3px] -top-[3px] inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold leading-4 text-accent-ink tabular-nums shadow-[0_0_0_2px_var(--color-panel)]"
          >
            {badgeText}
          </span>
        )}
      </button>

      {canShowPopover && (
        <SidebarConnectorUpdatePopover
          id={popoverId}
          open={popoverOpen}
          anchorRef={triggerRef}
          placement={rail ? "right" : "top"}
          snapshot={snapshot}
          batchStatus={batchStatus}
          onMouseEnter={clearTimers}
          onMouseLeave={scheduleClose}
          onFocusCapture={clearTimers}
          onBlurCapture={(event) => {
            const next = event.relatedTarget as Node | null;
            if (next && (event.currentTarget.contains(next) || triggerRef.current?.contains(next))) return;
            scheduleClose();
          }}
          onClose={closePopover}
          onRefresh={() => void refreshConnectorUpdates({ force: true, instances: state.instances, messaging })}
          onOpenUpdates={openUpdatesList}
          onOpenDetail={openDetail}
          onOpenBatchUpgrade={openBatchUpgrade}
        />
      )}
    </>
  );
}
