import { Fragment, useEffect, useLayoutEffect, useRef, useState, type ComponentProps, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, ListChecks } from "lucide-react";

import { approvalModeFor, type ApprovalMode } from "../../shared/approval-mode";
import { cn } from "@/lib/cn";
import { useMenuMotion } from "./MenuMotion";
import { MENU_ITEM_SEPARATOR, MENU_SHEET } from "./menu-recipe";
import { APPROVAL_LEVELS_URL, openExternalLink } from "@/lib/app-links";
import { t } from "@/lib/i18n";
import { pickerPlacement, type PickerPlacement } from "@/lib/picker-placement";
import {
  approvalModeOptions,
  approvalModeOptionsFor,
  approvalModeSelectionRequiresLocalDesktop,
  shownApprovalMode,
} from "@/lib/approval-mode-options";

export {
  approvalModeOptions,
  approvalModeOptionsFor,
  approvalModeSelectionRequiresLocalDesktop,
  type ApprovalModeOption,
} from "@/lib/approval-mode-options";

export function ApprovalModeSelector({
  approvalMode,
  autoApprove,
  providerName,
  driverKind,
  onSelect,
  align = "left",
  menuDirection = "up",
  wide = false,
  renderTrigger,
  busy = false,
  trustedModesAvailable = true,
  trustedModesNotice,
  onManageCommandAllowlist,
}: {
  approvalMode?: ApprovalMode;
  autoApprove?: boolean;
  providerName: string;
  driverKind: string;
  onSelect: (mode: ApprovalMode) => void;
  align?: "left" | "right";
  menuDirection?: "up" | "down";
  wide?: boolean;
  renderTrigger?: (props: ComponentProps<"button"> & { currentLabel: string; open: boolean }) => ReactNode;
  busy?: boolean;
  trustedModesAvailable?: boolean;
  trustedModesNotice?: string;
  onManageCommandAllowlist?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const motion = useMenuMotion(open);
  const wrapperRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [placement, setPlacement] = useState<PickerPlacement>();
  const mode = shownApprovalMode(driverKind, approvalModeFor({ approvalMode, autoApprove }));
  const allOptions = approvalModeOptions();
  const current = approvalModeOptionsFor(driverKind).find((option) => option.mode === mode)
    ?? allOptions.find((option) => option.mode === mode)
    ?? allOptions[0];
  const visibleOptions = approvalModeOptionsFor(driverKind, trustedModesAvailable);
  const requiresLocalDesktop = approvalModeSelectionRequiresLocalDesktop(
    mode,
    trustedModesAvailable,
  );

  useEffect(() => {
    function handleClickOutside(event: MouseEvent) {
      if (wrapperRef.current && !wrapperRef.current.contains(event.target as Node) && !menuRef.current?.contains(event.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const fillsRow = wide || renderTrigger !== undefined;
  useLayoutEffect(() => {
    if (!open) return;
    const place = () => {
      const anchor = triggerRef.current?.getBoundingClientRect();
      if (!anchor) return;
      const size = { width: fillsRow ? anchor.width : 340, height: menuRef.current?.scrollHeight || 480 };
      const viewport = { width: window.innerWidth, height: window.innerHeight };
      const automatic = pickerPlacement(anchor, size, viewport);
      const fits = menuDirection === "up" ? anchor.top - 14 >= size.height : viewport.height - anchor.bottom - 14 >= size.height;
      setPlacement(pickerPlacement(anchor, size, viewport, { edge: align, vertical: fits ? menuDirection === "up" ? "above" : "below" : automatic.vertical }));
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => { window.removeEventListener("resize", place);window.removeEventListener("scroll", place, true); };
  }, [open, fillsRow, menuDirection, align, driverKind]);

  useEffect(() => {
    if (!open) return;
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setOpen(false);
        triggerRef.current?.focus();
      }
    };
    window.addEventListener("keydown", closeOnEscape, true);
    return () => window.removeEventListener("keydown", closeOnEscape, true);
  }, [open]);

  const CurrentIcon = current.Icon;
  const modesDisabled = requiresLocalDesktop;
  const allowlistAction = onManageCommandAllowlist && (
    <button
      type="button"
      role="menuitem"
      onClick={() => {
        setOpen(false);
        triggerRef.current?.focus();
        onManageCommandAllowlist();
      }}
      className="flex items-center gap-2 rounded-md px-2 py-1.5 text-left text-[14px] text-ink hover:bg-menu-hover"
    >
      <ListChecks size={16} className="shrink-0 text-ink-secondary" />
      {t("commandAllowlist.title")}
    </button>
  );
  const triggerProps = {
    ref: triggerRef,
    type: "button" as const,
    "aria-haspopup": "menu" as const,
    "aria-expanded": open,
    onClick: () => setOpen((value) => !value),
  };
  return (
    <div className={cn("relative flex items-center", fillsRow && "w-full")} ref={wrapperRef}>
      {renderTrigger ? renderTrigger({ ...triggerProps, currentLabel: current.label, open }) : (
      <button
        {...triggerProps}
        aria-label={t("approvalMode.triggerAria", { mode: current.label, provider: providerName })}
        title={wide ? undefined : current.chip}
        className={cn(
          wide
            ? "flex h-8 w-full items-center justify-between rounded-lg border border-hairline/40 bg-inset px-2.5 text-[13px] text-ink hover:bg-raised"
            : "flex size-8 shrink-0 items-center justify-center rounded-full text-ink-secondary hover:bg-control hover:text-ink",
        )}
      >
        {wide ? (
          <span className="flex min-w-0 items-center gap-2">
            <CurrentIcon size={14} className="shrink-0 opacity-70" />
            <span className="truncate">{current.label}</span>
          </span>
        ) : (
          <CurrentIcon size={16} className="shrink-0 opacity-80" />
        )}
        {wide && <ChevronDown size={14} aria-hidden className="shrink-0 text-ink-secondary" />}
      </button>
      )}

      {motion.shown && createPortal(
        <div
          ref={menuRef}
          role="menu"
          aria-label={t("approvalMode.menuAria", { provider: providerName })}
          {...motion.exitProps}
          style={{ left: placement?.left, top: placement?.top, bottom: placement?.bottom, width: placement?.width, maxHeight: placement?.maxHeight, transformOrigin: placement?.origin, visibility: placement ? undefined : "hidden" }}
          className={cn(
            "fixed z-[80] overflow-y-auto", MENU_SHEET,
            motion.className,
          )}
        >
          <div className="px-2 pb-1 pt-1.5">
            <div className="text-[14px] font-medium text-ink">
              {t("approvalMode.question")}
            </div>
            {busy && <p role="status" className="mt-1 text-[12px] leading-snug text-ink-secondary">{t("approvalMode.whileWorking")}</p>}
            <button
              type="button"
              onClick={() => void openExternalLink(APPROVAL_LEVELS_URL)}
              className="mt-1 text-[12px] text-ink-secondary underline underline-offset-2 hover:text-ink"
            >
              {t("approvalMode.learnMore")}
            </button>
          </div>
          <div role="separator" className={MENU_ITEM_SEPARATOR} />
          <div className="flex flex-col gap-1">
            {visibleOptions.map((option) => {
              const selected = option.mode === mode;
              const Icon = option.Icon;
              return (
                <Fragment key={option.mode}>
                  <button
                    type="button"
                    role="menuitemradio"
                    aria-checked={selected}
                    disabled={modesDisabled}
                    title={requiresLocalDesktop ? t("approvalMode.customLocalOnly") : undefined}
                    onClick={() => {
                      if (modesDisabled) return;
                      onSelect(option.mode);
                      setOpen(false);
                    }}
                    className={cn(
                      "flex items-start gap-2 rounded-md px-2 py-1.5 text-left hover:bg-menu-hover",
                      modesDisabled && "cursor-not-allowed opacity-45 hover:bg-transparent",
                    )}
                  >
                    <Icon size={16} className="mt-px shrink-0 text-ink-secondary" />
                    <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                      <span className="flex items-center justify-between gap-3 text-[14px] text-ink">
                        {option.label}
                        {selected && <Check size={14} className="shrink-0" />}
                      </span>
                      <span className="block truncate text-[12px] leading-4 text-ink-secondary" title={option.description}>
                        {option.description}
                      </span>
                    </span>
                  </button>
                  {option.mode === "full" && allowlistAction}
                </Fragment>
              );
            })}
            {!visibleOptions.some((option) => option.mode === "full") && allowlistAction}
            {!trustedModesAvailable && (trustedModesNotice || driverKind === "codex" || requiresLocalDesktop) && (
              <div className="px-2 py-1.5 text-[12px] leading-snug text-ink-tertiary">
                {trustedModesNotice ?? t("approvalMode.customLocalOnlyDot")}
              </div>
            )}
          </div>
        </div>, document.body,
      )}
    </div>
  );
}
