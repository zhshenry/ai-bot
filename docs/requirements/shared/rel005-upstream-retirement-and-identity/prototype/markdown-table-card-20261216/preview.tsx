import { useEffect, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { ArrowUp, Check, ChevronDown, Copy, Download, FileCode2, FileText, Maximize2, Mic, MoreHorizontal, Plus, Table2 } from "lucide-react";
import { ChatMarkdown } from "@/components/ChatMarkdown";
import { BotAvatar } from "@/components/Avatar";
import { RichTable, TableDialog } from "@/components/RichTable";
import { copyText } from "@/lib/copy-text";
import { loadLocale } from "@/lib/i18n";
import { tableCsv } from "@/lib/table-data";
import "@/styles.css";
import "./prototype.css";

await loadLocale("zh");
document.documentElement.dataset.skin = new URLSearchParams(location.search).get("skin") ?? "daylight";
const headers = ["项目阶段", "负责人", "当前状态", "完成度"];
const rows = [["需求梳理", "林然", "已完成", "100%"], ["交互设计", "陈晨", "进行中", "75%"], ["联调验收", "周宁", "待开始", "0%"]];
const bot = { id: "design-only", name: "AI Bot", color: "blue" as const };
const htmlEscape = (value: string) => value.replace(/[&<>"']/g, char => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[char]!);
const html = () => `<table style="border-collapse:collapse"><thead><tr>${headers.map(value => `<th style="border:1px solid #ddd;padding:8px;text-align:left">${htmlEscape(value)}</th>`).join("")}</tr></thead><tbody>${rows.map(row => `<tr>${row.map(value => `<td style="border:1px solid #ddd;padding:8px">${htmlEscape(value)}</td>`).join("")}</tr>`).join("")}</tbody></table>`;
const tsv = () => [headers, ...rows].map(row => row.join("\t")).join("\n");
const markdown = () => [headers, ["---", "---", "---", "---:"], ...rows].map(row => `| ${row.join(" | ")} |`).join("\n");

function Prototype() {
  const [menu, setMenu] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [notice, setNotice] = useState("");
  const toolbar = useRef<HTMLDivElement>(null);
  const menuButton = useRef<HTMLButtonElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    menuRef.current?.querySelector<HTMLButtonElement>("button")?.focus();
    const outside = (event: PointerEvent) => { if (!toolbar.current?.contains(event.target as Node)) setMenu(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [menu]);
  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(""), 2400);
    return () => window.clearTimeout(timer);
  }, [notice]);
  const closeMenu = () => { setMenu(false); menuButton.current?.focus(); };
  const copy = async (format: "table" | "markdown" | "html") => {
    closeMenu();
    if (format === "table" && typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
      try {
        await navigator.clipboard.write([new ClipboardItem({ "text/html": new Blob([html()], { type: "text/html" }), "text/plain": new Blob([tsv()], { type: "text/plain" }) })]);
        setNotice("已复制表格"); return;
      } catch {}
    }
    const result = await copyText(format === "markdown" ? markdown() : format === "html" ? html() : tsv());
    setNotice(result === "copied" ? format === "table" ? "已复制制表符文本" : format === "markdown" ? "已复制 Markdown" : "已复制 HTML 源码" : "复制失败，请重试");
  };
  const download = () => {
    closeMenu();
    const url = URL.createObjectURL(new Blob(["\uFEFF", tableCsv(headers, rows)], { type: "text/csv;charset=utf-8" }));
    const link = document.createElement("a"); link.href = url; link.download = "项目进展.csv"; link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  const showExpanded = () => { closeMenu(); setExpanded(true); };
  return <div className="md-table-plan font-sans">
    <div className="design-label"><span>AI Bot · Markdown 表格</span><span>高保真原型 · 示例内容</span></div>
    <div className="chat-frame">
      <header className="chat-header"><div className="bot-chip"><BotAvatar bot={bot} size={28} animated={false} motion="none" label="" /><span>AI Bot</span></div><MoreHorizontal size={20} aria-hidden="true" /></header>
      <main className="thread">
        <div className="user-message">帮我整理一下当前项目的进展。</div>
        <div className="reply-sequence" data-prototype-reply="one-message">
          <div className="prose-bubble"><ChatMarkdown text="整理好了，下面是本周三个阶段的进展。" /></div>
          <section className="standalone-table" aria-label="项目进展表格" data-design-table>
            <div className="table-tools-space">
              <div ref={toolbar} className="split-copy" data-open={menu || undefined}>
                <button type="button" aria-label="复制表格" title="复制为表格，便于粘贴到文档和表格应用" onClick={() => void copy("table")}><Copy size={16} /></button>
                <button ref={menuButton} type="button" aria-label="选择表格复制格式" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><ChevronDown size={15} /></button>
                {menu && <div ref={menuRef} className="copy-menu" role="menu" aria-label="表格操作" onKeyDown={event => {
                  if (event.key === "Escape") { event.stopPropagation(); closeMenu(); }
                  const items = Array.from(menuRef.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]') ?? []);
                  const index = items.indexOf(document.activeElement as HTMLButtonElement);
                  if (["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) {
                    event.preventDefault();
                    items[event.key === "Home" ? 0 : event.key === "End" ? items.length - 1 : (index + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
                  }
                }}>
                  <button role="menuitem" onClick={() => void copy("table")}><Table2 size={17} /><span>复制为表格</span><Check size={15} className="menu-check" /></button>
                  <button role="menuitem" onClick={() => void copy("markdown")}><FileText size={17} /><span>复制为 Markdown</span></button>
                  <button role="menuitem" onClick={() => void copy("html")}><FileCode2 size={17} /><span>复制 HTML 源码</span></button>
                  <div role="separator" />
                  <button role="menuitem" onClick={download}><Download size={17} /><span>下载 CSV</span></button>
                  <button role="menuitem" onClick={showExpanded}><Maximize2 size={17} /><span>展开表格</span></button>
                </div>}
              </div>
            </div>
            <div className="table-scroll"><table><thead><tr>{headers.map((value, index) => <th key={value} className={index === 3 ? "numeric" : undefined}>{value}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={row[0]}>{row.map((value, index) => <td key={index} className={index === 3 ? "numeric" : undefined}>{value}</td>)}</tr>)}</tbody></table></div>
            <span className="copy-notice" role="status">{notice}</span>
          </section>
          <div className="prose-bubble"><ChatMarkdown text="建议先完成交互设计，再安排联调验收。" /></div>
        </div>
      </main>
      <footer className="composer-area"><div className="composer-preview"><Plus size={22} /><span>给 AI Bot 发消息</span><Mic size={19} /><span className="send-icon"><ArrowUp size={18} /></span></div></footer>
    </div>
    <p className="design-caption">正文与表格分开呈现，仍属于同一条回复。</p>
    {expanded && <TableDialog fit title="项目进展" returnFocus={menuButton.current} onClose={() => setExpanded(false)}><RichTable columns={headers.map(text => ({ text }))} rows={rows.map(row => row.map(text => ({ text })))} name="项目进展" expanded fit /></TableDialog>}
  </div>;
}

createRoot(document.getElementById("root")!).render(<Prototype />);
