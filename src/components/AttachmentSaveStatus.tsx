import type { ReactNode } from "react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";

export function AttachmentSaveStatus({ state, failure, outsideWorkspace }: {
  state: "saving" | "saved" | "failed";
  failure: string;
  outsideWorkspace?: ReactNode;
}) {
  const failed = state === "failed";
  return (
    <div role={failed ? "alert" : "status"}
      className={cn("border-t border-hairline/30 px-2.5 py-1.5 text-[11px]",
        failed ? "text-danger" : state === "saved" ? "text-success" : "text-ink-secondary")}>
      {state === "saving" ? t("attach.downloading") : state === "saved" ? t("attach.downloaded") : failure}
      {failed && outsideWorkspace && (
        <div className="mt-1 flex flex-wrap items-center gap-x-1.5">{outsideWorkspace}</div>
      )}
    </div>
  );
}
