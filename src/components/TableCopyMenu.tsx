import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Copy, Download, FileText, Maximize2, Table2 } from "lucide-react";
import { COPY_FEEDBACK_MS, copyTable, copyText } from "@/lib/copy-text";
import { exportRows, tableMarkdown } from "@/lib/table-export";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import type { TableCell, TableColumn } from "./RichTable";
import { SidebarPopoverMenu } from "./SidebarPopoverMenu";

export function TableCopyMenu({ columns, rows, order, download, expand }: {
  columns: TableColumn[]; rows: TableCell[][]; order: number[]; download: () => void; expand?: (trigger: HTMLButtonElement) => void;
}) {
  const controls = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const [notice, setNotice] = useState<"table" | "plain" | "markdown" | "failed" | null>(null);
  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(() => setNotice(null), notice === "failed" ? 3000 : COPY_FEEDBACK_MS);
    return () => clearTimeout(timer);
  }, [notice]);
  const copy = async (markdown = false) => {
    if (pending.current) return;
    pending.current = true;
    try {
      const data = exportRows(columns, rows, order);
      if (markdown) setNotice(await copyText(tableMarkdown(data)) === "copied" ? "markdown" : "failed");
      else setNotice(await copyTable(data));
    } catch {
      setNotice("failed");
    } finally {
      pending.current = false;
    }
  };
  const feedback = notice === "failed" ? t("table.copyFailed") : notice === "markdown" ? t("table.copiedMarkdown")
    : notice === "plain" ? t("table.copiedPlain") : t("table.copiedTable");
  return <div className={cn("flex min-w-0 items-center justify-end gap-2", expand && "h-9 px-3 pt-2 touch:h-12")}>
    {notice && <span role={notice === "failed" ? "alert" : "status"} title={feedback} className="truncate text-[12px] text-ink-secondary">{feedback}</span>}
    <div ref={controls} className={cn("flex shrink-0 items-center rounded-[10px] border border-hairline bg-composer text-ink-secondary shadow-sm",
      expand && !notice && "opacity-0 transition-opacity group-hover/table:opacity-100 focus-within:opacity-100 has-[[aria-expanded=true]]:opacity-100 touch:opacity-100")}>
      <button type="button" aria-label={t("table.copyPlain")} title={t("table.copyRich")} onClick={() => void copy()}
        className="flex h-7 w-8 items-center justify-center rounded-s-[9px] hover:bg-ink/5 focus-visible:ring-2 focus-visible:ring-accent touch:size-10">
        {notice && notice !== "failed" ? <Check size={16} /> : <Copy size={16} />}
      </button>
      <SidebarPopoverMenu align="end" width={236} ariaLabel={t("table.actions")} triggerLabel={t("table.chooseFormat")}
        triggerClassName="flex size-7 items-center justify-center rounded-e-[9px] border-s border-hairline hover:bg-ink/5 aria-expanded:bg-ink/5 focus-visible:ring-2 focus-visible:ring-accent touch:size-10"
        renderTrigger={() => <ChevronDown size={15} />}
        items={[
          { key: "table", label: t("table.copyRich"), icon: <Table2 size={16} />, trailing: <Check size={15} />, onSelect: () => void copy() },
          { key: "markdown", label: t("table.copyMarkdown"), icon: <FileText size={16} />, onSelect: () => void copy(true) },
          { key: "csv", label: t("table.downloadCsv"), icon: <Download size={16} />, separatorBefore: true, onSelect: download },
          ...expand ? [{ key: "expand", label: t("table.expand"), icon: <Maximize2 size={16} />, onSelect: () => {
            const trigger = controls.current?.querySelector<HTMLButtonElement>('button[aria-haspopup="menu"]');
            if (trigger) expand(trigger);
          } }] : [],
        ]} />
    </div>
  </div>;
}
