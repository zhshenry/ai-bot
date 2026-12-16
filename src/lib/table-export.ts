import { isValidElement, type ReactNode } from "react";
import type { ClipboardCell } from "../../electron/clipboard-write.mjs";
import type { TableCell, TableColumn } from "@/components/RichTable";

function exportCell(cell: TableCell, align?: string): ClipboardCell {
  const parts: ClipboardCell["parts"] = [];
  const visit = (node: ReactNode, href?: string) => {
    if (Array.isArray(node)) node.forEach(child => visit(child, href));
    else if (typeof node === "string" || typeof node === "number") parts.push({ text: String(node), href });
    else if (isValidElement<{ children?: ReactNode; href?: string; alt?: string }>(node)) {
      const url = node.props.href;
      visit(node.type === "br" ? "\n" : node.props.children ?? node.props.alt, url && /^https?:\/\/[^\s]+$/i.test(url) ? url : href);
    }
  };
  visit(cell.content ?? cell.text);
  return { align, parts };
}

export function exportRows(columns: TableColumn[], rows: TableCell[][], order: number[]) {
  const cells = (row: TableCell[]) => columns.map((column, index) => exportCell(row[index] ?? { text: "" }, column.align));
  return [cells(columns), ...order.map(index => cells(rows[index]!))];
}

export function tableMarkdown([header, ...rows]: ClipboardCell[][]) {
  const line = (cells: string[]) => "| " + cells.join(" | ") + " |";
  const escape = (text: string) => text.replace(/([\\|`*_~[\]<>])/g, "\\$1").replace(/\r\n?|\n/g, "<br>");
  const render = (row: ClipboardCell[]) => line(row.map(cell => cell.parts.map(({ text, href }) =>
    href ? "[" + escape(text) + "](<" + href.replace(/[<>|\\]/g, encodeURIComponent) + ">)" : escape(text)).join("")));
  const divider = line(header.map(({ align }) => align === "right" ? "---:" : align === "center" ? ":---:" : align === "left" ? ":---" : "---"));
  return [render(header), divider, ...rows.map(render)].join("\n");
}
