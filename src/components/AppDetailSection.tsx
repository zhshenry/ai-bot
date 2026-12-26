import { createContext, useContext, useId, type ReactNode } from "react";
import { t } from "@/lib/i18n";

/** Optional detail blocks rendered directly below the status section (e.g. Local AI usage summary & native sessions). */
export const AppDetailAfterStatus = createContext<ReactNode>(null);

export function AppDetailSection({ kind, children, page = true }: {
  kind: "capabilities" | "status" | "quota" | "sessions" | "tips"; children: ReactNode; page?: boolean;
}) {
  const id = useId();
  const afterStatus = useContext(AppDetailAfterStatus);
  if (!page) return <>{children}</>;
  return (
    <>
      <section aria-labelledby={id} data-app-detail-section={kind} className="min-w-0 space-y-2">
        <h4 id={id} className="text-[14px] font-semibold leading-5 text-ink">{t(`apps.detail.${kind}`)}</h4>
        <div className="min-w-0 space-y-2 text-[13px] leading-5 text-ink-secondary">{children}</div>
      </section>
      {kind === "status" && afterStatus}
    </>
  );
}
