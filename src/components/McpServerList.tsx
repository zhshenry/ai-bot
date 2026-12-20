import { useState, type ReactNode } from "react";
import { Check, ChevronDown, CircleAlert, Plus } from "lucide-react";
import { t } from "@/lib/i18n";
import { hostedConnections, hostedMcpApp } from "@/lib/hosted-mcp-apps";
import { isRemoteMcpListing, type McpServerListing } from "./mcp-draft";
import type { ProbeResult } from "./McpServersPanel";
import { CatalogSearch, filterPill } from "./AppCatalogToolbar";

const labels = { all: "apps.filter.all", connected: "apps.connected", attention: "hub.attention", disabled: "hub.disabled" } as const;
type Filter = keyof typeof labels;

export function mcpHealth(server: McpServerListing, probe?: ProbeResult) {
  if (server.keyOff || probe?.ok === false) return "attention";
  if (!server.enabled || server.managedBy) return "disabled";
  const hosted = hostedMcpApp(server);
  if (hosted && !hostedConnections([server])[hosted.id]) return "attention";
  return isRemoteMcpListing(server) && server.auth === "needs-sign-in" ? "attention" : "connected";
}

export function useMcpList(servers: McpServerListing[], probes: Record<string, ProbeResult>) {
  const [filter, choose] = useState<Filter>("all");
  const [search, update] = useState("");
  const matches = servers.filter(server => {
    const address = isRemoteMcpListing(server) ? server.url : server.command;
    return [server.name, hostedMcpApp(server)?.label, address].join(" ").toLowerCase().includes(search.trim().toLowerCase());
  });
  const counts = { all: matches.length, connected: 0, attention: 0, disabled: 0 };
  const visible = matches.filter(server => {
    const state = mcpHealth(server, probes[server.name]);
    counts[state]++;
    return filter === "all" || state === filter;
  });
  return { filter, choose, search, update, counts, visible };
}

export function McpListToolbar({ list, add, disabled, reason }: {
  list: ReturnType<typeof useMcpList>; add(): void; disabled: boolean; reason?: string;
}) {
  return <div className="flex flex-col gap-3.5">
    <h3 id="mcp-servers-title" className="sr-only">{t("mcp.title")}</h3>
    <CatalogSearch value={list.search} update={list.update} placeholder={t("hub.servers")}>
      <button type="button" data-mcp-add disabled={disabled} title={reason} onClick={add} aria-label={t("apps.mcp.add")}
        className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-full bg-ink px-3.5 text-[13px] font-medium text-app hover:opacity-85 disabled:opacity-50">
        <Plus size={15} />{t("hub.add")}
      </button>
    </CatalogSearch>
    <div className="flex flex-wrap gap-2">
      {(Object.keys(labels) as Filter[]).map(id => <button key={id} type="button" data-mcp-filter={id} aria-pressed={list.filter === id}
        className={filterPill(list.filter === id)} onClick={() => list.choose(id)}>{t(labels[id])} {list.counts[id]}</button>)}
    </div>
  </div>;
}

export function McpServerRow({ embedded, server, result, icon, children }: {
  embedded: boolean; server: McpServerListing; result?: ProbeResult; icon: ReactNode; children: ReactNode;
}) {
  const hosted = hostedMcpApp(server);
  if (!embedded) return <div data-hosted-server={hosted?.id} className="rounded-2xl border border-hairline/50 bg-card px-4 py-4 sm:px-5">{children}</div>;
  const state = mcpHealth(server, result);
  const remote = isRemoteMcpListing(server);
  const count = result?.ok ? result.total ?? result.tools?.length : undefined;
  return <details open={state === "attention"} data-hosted-server={hosted?.id} data-mcp-state={state}
    className="group/server rounded-2xl border border-hairline/60 bg-composer">
    <summary className="flex cursor-pointer list-none items-center gap-3 rounded-2xl px-3.5 py-2.5 hover:bg-raised/40">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-raised text-ink-secondary">{icon}</span>
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[14px] font-semibold text-ink" title={server.name}>{hosted?.label ?? server.name}</span>
        <span className="truncate text-[12px] text-ink-secondary">{t(remote ? "hub.remote" : "hub.local")}{count !== undefined && " · " + t("hub.tools", { count })}</span>
      </span>
      <span className="inline-flex shrink-0 items-center gap-1 text-[13px] text-ink-secondary">
        {state === "connected" && <Check size={15} className="text-success" />}
        {state === "attention" && <CircleAlert size={14} className="text-warning" />}
        <span className={state === "attention" ? "text-warning" : undefined}>{t(labels[state])}</span>
      </span>
      <ChevronDown size={15} className="shrink-0 text-ink-secondary transition-transform group-open/server:rotate-180" />
    </summary>
    <div className="mx-4 border-t border-hairline/60 py-3">
      {state === "attention" && remote && !server.keyOff && server.auth === "needs-sign-in" && !server.runsOn && !server.managedBy && <div className="mb-3 flex items-center gap-2 rounded-xl bg-warning/10 p-3 text-[13px] text-warning">
        <CircleAlert size={15} />{t("hub.login")}
      </div>}
      {children}
    </div>
  </details>;
}
