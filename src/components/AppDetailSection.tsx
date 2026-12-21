import { useId, type ReactNode } from "react";
import { t } from "@/lib/i18n";
import { ProductSourceRows } from "./ProductSources";

export function AppDetailSection({ kind, children, page = true }: {
  kind: "capabilities" | "status" | "tips"; children: ReactNode; page?: boolean;
}) {
  const id = useId();
  if (!page) return <>{children}</>;
  return <section aria-labelledby={id} data-app-detail-section={kind} className="min-w-0 space-y-2">
    <h4 id={id} className="text-[14px] font-semibold leading-5 text-ink">{t(`apps.detail.${kind}`)}</h4>
    <div className="min-w-0 space-y-2 text-[13px] leading-5 text-ink-secondary">
      {kind === "status" ? <ProductSourceRows>{children}</ProductSourceRows> : children}
    </div>
  </section>;
}
