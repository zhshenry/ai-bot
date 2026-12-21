import { useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, CircleAlert, CircleArrowUp, CircleCheck, Search, Server, X } from "lucide-react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import type { LocaleKey } from "@/locales";
import type { AppsFilter } from "./PluginsPanel";

export function CatalogSearch({ value, update, placeholder, children }: {
  value: string; update(value: string): void; placeholder: string; children: ReactNode;
}) {
  const input = useRef<HTMLInputElement>(null);
  return <div className="flex min-w-0 items-center gap-2">
    <div className="flex h-9 min-w-0 flex-1 items-center gap-2 rounded-full border border-hairline bg-composer px-3 focus-within:outline-2 focus-within:outline-offset-1 focus-within:outline-accent-border">
      <Search size={15} className="shrink-0 text-ink-secondary" />
      <input ref={input} value={value} onChange={event => update(event.target.value)} placeholder={placeholder} aria-label={placeholder}
        className="min-w-0 flex-1 bg-transparent text-[14px] text-ink placeholder:text-ink-tertiary focus:outline-none" />
      {value && <button type="button" aria-label={t("hub.clear")} className="rounded-full p-1 text-ink-secondary hover:bg-raised" onClick={() => { update(""); input.current?.focus(); }}><X size={14} /></button>}
    </div>
    {children}
  </div>;
}

export const filterPill = (selected: boolean) => cn("inline-flex h-7 shrink-0 items-center gap-1.5 rounded-full px-2.5 sm:px-3 text-[13px] font-medium transition-colors",
  selected ? "bg-ink text-app" : "bg-control/70 text-ink hover:bg-raised-hover");

type Filters = { filter: AppsFilter; choose(id: AppsFilter): void };

export function CatalogCounts({ filter, choose, connected, attention, updates = 0 }: Filters & { connected: number; attention: number; updates?: number }) {
  return <>{(["connected", "updates", "attention"] as const).map(id => {
    const active = filter === id;
    if (id === "attention" && !attention && !active) return null;
    if (id === "updates" && !updates && !active) return null;
    return <button type="button" key={id} data-apps-filter={id} aria-pressed={active} onClick={() => choose(active ? "all" : id)}
      className={cn("inline-flex h-8 items-center gap-1 rounded-full px-1 text-[12px] font-medium transition-colors sm:gap-1.5 sm:px-2 sm:text-[13px]", active ? "bg-raised" : "hover:bg-raised/60",
        id === "attention" ? "text-warning" : id === "updates" ? "text-accent-text" : "text-ink-secondary")}>
      {id === "connected" ? <><CircleCheck size={15} className="text-success" />{t("apps.connectedCount", { count: connected })}</>
        : id === "updates" ? <><CircleArrowUp size={15} />{t("hub.updates")} {updates}</>
        : <><CircleAlert size={15} />{t("hub.attention")} {attention}</>}
    </button>;
  })}</>;
}

export function CatalogFilters({ filter, choose, categories, typed, setSearch }: Filters & {
  categories: { id: AppsFilter; label: LocaleKey }[]; typed: string; setSearch(value: string): void;
}) {
  const [open, setOpen] = useState(false);
  const container = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => { if (!container.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);
  const more = categories.filter(({ id }) => !["messaging", "email", "local-ai", "developer-tools"].includes(id));
  const current = more.find(({ id }) => id === filter);
  const item = (id: AppsFilter, label: string, extra = false) =>
    <button key={id} type="button" data-apps-filter={id} data-apps-category={id} aria-pressed={filter === id}
      onClick={() => { choose(filter === id ? "all" : id); setOpen(false); if (extra) trigger.current?.focus(); }}
      className={extra ? "w-full rounded-lg px-3 py-2 text-start text-[13px] hover:bg-raised aria-pressed:bg-raised" : filterPill(id === filter)}>{label}</button>;
  return <>
    <CatalogSearch value={typed} update={setSearch} placeholder={t("hub.search")}>
      <button type="button" data-apps-filter="mcp" onClick={() => choose("mcp")}
        className="inline-flex h-9 shrink-0 items-center gap-2 rounded-full border border-hairline bg-composer px-3.5 text-[13px] font-medium text-ink hover:bg-raised">
        <Server size={15} />{t("apps.filter.mcp")}
      </button>
    </CatalogSearch>
    <div className="flex flex-wrap items-center gap-2" role="group" aria-label={t("apps.categoriesAria")}>
      {item("all", t("apps.filter.all"))}
      {categories.some(category => category.id === "messaging") && item("messaging", t("imChannels.title"))}
      {item("email", t("apps.filter.email"))}
      {item("local-ai", t("piAgent.cliApps"))}
      {item("developer-tools", t("apps.category.developerTools"))}
      <div ref={container} className="relative min-w-28" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false); }}
        onKeyDown={event => { if (open && event.key === "Escape") { event.preventDefault(); event.stopPropagation(); setOpen(false); trigger.current?.focus(); } }}>
        <button type="button" ref={trigger} data-apps-more aria-expanded={open} className={filterPill(!!current)} onClick={() => setOpen(!open)}>
          {current ? t(current.label) : t("hub.more")}<ChevronDown size={14} />
        </button>
        <div hidden={!open} className="absolute start-0 top-full z-10 mt-1 min-w-28 rounded-xl border border-hairline bg-menu p-1 text-ink shadow-lg">
          {more.map(({ id, label }) => item(id, t(label), true))}
        </div>
      </div>
    </div>
  </>;
}
