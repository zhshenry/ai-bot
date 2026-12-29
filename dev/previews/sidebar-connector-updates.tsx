import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { Check, Grid2X2Plus, LoaderCircle } from "lucide-react";
import { loadLocale, setLocale, t } from "../../src/lib/i18n";
import { cn } from "../../src/lib/cn";
import { BOT_BUTTON, botButtonStyle } from "../../src/lib/bot-button";
import { SIMPLE_TOP_BUTTON } from "../../src/components/SidebarSimpleTop";
import { SidebarConnectorUpdatePopover } from "../../src/components/SidebarConnectorUpdatePopover";
import type { BatchUpgradeStatus } from "../../src/components/BatchUpgrade";
import type { ConnectorUpdatePreviewItem, ConnectorUpdatesSnapshot } from "../../src/lib/connector-updates";
import "../../src/styles.css";

const params = new URLSearchParams(location.search);
const lang = params.get("lang") === "en" ? "en" : "zh";
const skin = params.get("skin") || "daylight";
const initialMode = params.get("mode") === "rail" ? "rail" : "expanded";
const initialState = (params.get("state") || "3") as "0" | "3" | "12" | "updating" | "offline";
const initialMainUpdate = params.get("mainUpdate") === "1";
const initialOpen = params.get("open") !== "0";

document.documentElement.lang = lang;
document.documentElement.dataset.skin = skin;

const BLUE_RING_UPDATES =
  "ring-0! text-accent-text hover:text-accent-text shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-accent)_72%,transparent),0_0_0_3px_color-mix(in_srgb,var(--color-accent)_10%,transparent)] hover:bg-[color-mix(in_srgb,var(--color-accent)_8%,var(--color-menu))] hover:shadow-[inset_0_0_0_1.5px_var(--color-accent),0_0_0_3px_color-mix(in_srgb,var(--color-accent)_16%,transparent)] aria-expanded:bg-[color-mix(in_srgb,var(--color-accent)_8%,var(--color-menu))] aria-expanded:shadow-[inset_0_0_0_1.5px_var(--color-accent),0_0_0_3px_color-mix(in_srgb,var(--color-accent)_16%,transparent)]";
const BLUE_RING_UPDATING =
  "ring-0! text-accent-text hover:text-accent-text shadow-[inset_0_0_0_1.5px_color-mix(in_srgb,var(--color-accent)_60%,transparent),0_0_0_3px_color-mix(in_srgb,var(--color-accent)_10%,transparent)]";

function buildItems(count: number): ConnectorUpdatePreviewItem[] {
  const base: ConnectorUpdatePreviewItem[] = [
    {
      id: "codex",
      product: "cli-codex",
      name: "Codex",
      current: "1.0.0",
      version: "1.1.0",
      changes: lang === "en" ? "Warm pool & dual-channel quota sync" : "接入同目录热连接池与双通道额度采集",
      inUse: true,
      sourceCount: 2,
      detailTarget: { kind: "native", id: "codex" },
    },
    {
      id: "claude",
      product: "cli-claude",
      name: "Claude Code",
      current: "1.0.0",
      version: "1.1.0",
      changes: lang === "en" ? "Native approval channel & fallback install" : "升级原生审批通道并支持校验兜底安装",
      addedPermissions: true,
      sourceCount: 2,
      detailTarget: { kind: "native", id: "claude" },
    },
    {
      id: "officeace-desktop",
      product: "officeace-desktop",
      name: lang === "en" ? "OfficeAce" : "果办 OfficeAce",
      current: "1.0.0",
      version: "1.1.0",
      changes: lang === "en" ? "On-demand launch & version compatibility" : "支持按需唤醒与升级保留原账号绑定",
      sourceCount: 1,
      detailTarget: { kind: "desktop-app", id: "officeace-desktop" },
    },
  ];
  if (count <= 3) return base.slice(0, count);
  return [
    ...base,
    ...Array.from({ length: count - 3 }, (_, i) => ({
      id: `extra-${i + 4}`,
      product: `extra-${i + 4}`,
      name: `Connector ${i + 4}`,
      current: "1.0.0",
      version: "1.1.0",
      changes: lang === "en" ? "Connector reliability improvements" : "连接稳定性与性能改进",
      sourceCount: 1,
      detailTarget: { kind: "hosted" as const, id: "github" },
    })),
  ];
}

function PreviewApp() {
  const [preset, setPreset] = useState<"0" | "3" | "12" | "updating" | "offline">(initialState);
  const [rail, setRail] = useState(initialMode === "rail");
  const [mainUpdate, setMainUpdate] = useState(initialMainUpdate);
  const [popoverOpen, setPopoverOpen] = useState(initialOpen);
  const [lastAction, setLastAction] = useState("ready");
  const triggerRef = useRef<HTMLButtonElement>(null);

  const snapshot: ConnectorUpdatesSnapshot = preset === "0"
    ? { count: 0, items: [], offline: false, checking: false, supported: true, checkedAt: Date.now() }
    : preset === "offline"
      ? { count: 0, items: [], offline: true, checking: false, supported: true, checkedAt: Date.now() }
      : preset === "12"
        ? { count: 12, items: buildItems(12), offline: false, checking: false, supported: true, checkedAt: Date.now() }
        : { count: 3, items: buildItems(3), offline: false, checking: false, supported: true, checkedAt: Date.now() };

  const batchStatus: BatchUpgradeStatus = preset === "updating"
    ? { active: true, running: true, total: 3, done: 1, failed: 0, currentName: "Codex" }
    : { active: false, running: false, total: 0, done: 0, failed: 0 };

  const isUpgrading = batchStatus.running;
  const hasUpdates = !isUpgrading && snapshot.count > 0;
  const canShowPopover = isUpgrading || hasUpdates;
  const badgeText = snapshot.count > 9 ? "9+" : String(snapshot.count);

  useEffect(() => {
    setPopoverOpen(initialOpen);
  }, []);

  const appsButton = (
    <button
      ref={triggerRef}
      type="button"
      data-sidebar-nav="apps"
      data-apps-update-state={isUpgrading ? "updating" : hasUpdates ? "updates" : "idle"}
      aria-label={t("sidebar.connectApps")}
      aria-expanded={canShowPopover ? popoverOpen : undefined}
      onClick={() => canShowPopover ? setPopoverOpen(value => !value) : setLastAction("open-all")}
      className={cn(
        SIMPLE_TOP_BUTTON,
        "relative bg-menu",
        isUpgrading ? BLUE_RING_UPDATING : hasUpdates ? BLUE_RING_UPDATES : undefined,
      )}
    >
      <Grid2X2Plus size={16} aria-hidden="true" />
      {isUpgrading && (
        <span
          aria-hidden="true"
          data-apps-update-badge="updating"
          className="pointer-events-none absolute -right-[3px] -top-[3px] inline-flex size-[17px] items-center justify-center rounded-full bg-menu text-accent-text shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--color-accent)_45%,transparent),0_0_0_2px_var(--color-panel)]"
        >
          <LoaderCircle size={10} strokeWidth={2.4} className="animate-spin motion-reduce:animate-none" />
        </span>
      )}
      {hasUpdates && (
        <span
          aria-hidden="true"
          data-apps-update-badge="count"
          className="pointer-events-none absolute -right-[3px] -top-[3px] inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-accent px-1 text-[10px] font-bold leading-4 text-accent-ink tabular-nums shadow-[0_0_0_2px_var(--color-panel)]"
        >
          {badgeText}
        </span>
      )}
    </button>
  );

  const mainUpdateButton = mainUpdate ? (
    <button
      type="button"
      data-update-indicator="downloaded"
      aria-label="Restart to update"
      style={botButtonStyle("blue")}
      className={cn(BOT_BUTTON, "relative flex size-9 shrink-0 items-center justify-center rounded-full shadow-sm")}
    >
      <Check size={20} strokeWidth={2.4} aria-hidden="true" />
    </button>
  ) : null;

  return (
    <div className="flex min-h-dvh w-full bg-app text-ink">
      <aside
        data-preview-sidebar={rail ? "rail" : "expanded"}
        className={cn(
          "flex h-dvh shrink-0 flex-col justify-between border-r-[0.5px] border-edge bg-panel",
          rail ? "w-[92px]" : "w-[280px]",
        )}
      >
        <div className="flex flex-col gap-2 p-3">
          {!rail ? (
            <>
              <div className="px-2 py-1 text-[12px] font-medium text-ink-tertiary">AI Bot · REL027 Preview</div>
              <div className="flex items-center gap-2.5 rounded-xl bg-raised px-2.5 py-2">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-accent/15 text-[12px] font-semibold text-accent-text">RD</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-medium text-ink">{lang === "en" ? "Dev Lead Bot" : "研发主助手"}</div>
                  <div className="truncate text-[12px] text-ink-secondary">{lang === "en" ? "Ready for tasks" : "随时处理本机与云端任务"}</div>
                </div>
              </div>
              <div className="flex items-center gap-2.5 rounded-xl px-2.5 py-2">
                <span className="inline-flex size-8 shrink-0 items-center justify-center rounded-full bg-success/15 text-[12px] font-semibold text-success">QA</span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-[13.5px] font-medium text-ink">{lang === "en" ? "QA Assistant" : "质量验收助手"}</div>
                  <div className="truncate text-[12px] text-ink-secondary">{lang === "en" ? "Idle" : "待命中"}</div>
                </div>
              </div>
            </>
          ) : (
            <div className="flex flex-col items-center gap-2 pt-2">
              <span className="inline-flex size-10 items-center justify-center rounded-xl bg-raised text-[12px] font-semibold text-accent-text">RD</span>
              <span className="inline-flex size-10 items-center justify-center rounded-xl text-[12px] font-semibold text-success">QA</span>
            </div>
          )}
        </div>

        {rail ? (
          <div data-sidebar-rail-footer="" className="relative flex flex-col items-center gap-2 px-2 pb-4 pt-2">
            {appsButton}
            {mainUpdateButton}
            <div className="inline-flex size-9 items-center justify-center rounded-full bg-ink/[0.08] text-[13px] font-medium text-ink-secondary">O</div>
          </div>
        ) : (
          <div data-sidebar-footer="simple" className="px-4 pb-3 pt-0">
            <div className="flex items-center gap-2">
              <div className="flex min-w-0 flex-1 items-center gap-2.5 py-1">
                <span className="inline-flex size-9 shrink-0 items-center justify-center rounded-full bg-ink/[0.08] text-[14px] font-medium text-ink-secondary">O</span>
                <span data-preview-username="" className="truncate text-[14.5px] font-medium text-ink">OnOSaN</span>
              </div>
              {appsButton}
              {mainUpdateButton}
            </div>
          </div>
        )}
      </aside>

      <main className="flex min-w-0 flex-1 flex-col gap-3 p-6">
        <div className="flex flex-wrap items-center gap-2 text-[12px]">
          {(["0", "3", "12", "updating", "offline"] as const).map(key => (
            <button
              key={key}
              type="button"
              onClick={() => setPreset(key)}
              className={cn(
                "rounded-full border border-hairline px-3 py-1 font-medium",
                preset === key ? "bg-ink text-app" : "bg-menu text-ink",
              )}
            >
              state={key}
            </button>
          ))}
          <button type="button" onClick={() => setRail(v => !v)} className="rounded-full border border-hairline bg-menu px-3 py-1 font-medium text-ink">
            {rail ? "mode=rail" : "mode=expanded"}
          </button>
          <button type="button" onClick={() => setMainUpdate(v => !v)} className="rounded-full border border-hairline bg-menu px-3 py-1 font-medium text-ink">
            mainUpdate={mainUpdate ? "1" : "0"}
          </button>
          <span data-preview-action="" className="text-ink-secondary">action: {lastAction}</span>
        </div>
      </main>

      <SidebarConnectorUpdatePopover
        id="preview-connector-update-popover"
        open={canShowPopover && popoverOpen}
        anchorRef={triggerRef}
        placement={rail ? "right" : "top"}
        snapshot={snapshot}
        batchStatus={batchStatus}
        onMouseEnter={() => {}}
        onMouseLeave={() => {}}
        onClose={() => setPopoverOpen(false)}
        onRefresh={() => setLastAction("refresh")}
        onOpenUpdates={() => setLastAction("open-updates")}
        onOpenDetail={(item) => setLastAction(`detail:${item.id}`)}
        onOpenBatchUpgrade={() => setLastAction("open-batch")}
      />
    </div>
  );
}

void loadLocale(lang).then(() => {
  setLocale(lang);
  createRoot(document.getElementById("root")!).render(<PreviewApp />);
});
