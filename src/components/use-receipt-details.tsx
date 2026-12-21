import type { ReactNode } from "react";
import { ChevronDown } from "lucide-react";
import { useDisclosureMotion } from "@/hooks/use-disclosure-motion";
import { t } from "@/lib/i18n";

export function useReceiptDetails(className: string, hideLabel = t("receipt.hideDetails"), regionLabel?: string) {
  const { open, mounted, onKeyDown, triggerProps, arrowClass, panelProps } = useDisclosureMotion();
  const triggerId = `${panelProps.id}-trigger`;
  const showLabel = t("approval.applied.details");
  const button = <button {...triggerProps} id={triggerId} type="button" className={className}>
    <span className="grid justify-items-end after:invisible after:col-start-1 after:row-start-1 after:content-[attr(data-alternate)]" data-alternate={open ? showLabel : hideLabel}>
      <span className="col-start-1 row-start-1">{open ? hideLabel : showLabel}</span>
    </span>
    <ChevronDown size={13} aria-hidden="true" className={`${arrowClass} ${open ? "rotate-180" : ""}`} />
  </button>;
  const panel = (render: () => ReactNode) => <div {...panelProps}>
    {mounted && <div className="min-h-0 min-w-0">
      <div role="region" aria-label={regionLabel} aria-labelledby={regionLabel ? undefined : triggerId} tabIndex={0}
        className="mt-3 max-h-80 space-y-4 overflow-auto border-t border-hairline/60 pt-3 text-ink outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-focus">
        {render()}
      </div>
    </div>}
  </div>;
  return { button, panel, onKeyDown };
}
