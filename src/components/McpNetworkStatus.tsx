import { useEffect, useRef } from "react";
import { t } from "@/lib/i18n";
import { api } from "@/state/store";
import type { McpServerListing, RemoteMcpListing } from "./mcp-draft";
import type { ProbeResult } from "./McpServersPanel";

export function networkFailure(result: ProbeResult) {
  if (result.ok || !result.reason || result.reason === "keys") return;
  return t(`mcp.network.${result.reason}`);
}

export function McpNetworkStatus({ server, result, paused, onResult }: {
  server: RemoteMcpListing;
  result: ProbeResult;
  paused: boolean;
  onResult(next: ProbeResult, updated?: McpServerListing[]): void;
}) {
  const receive = useRef(onResult);
  receive.current = onResult;
  const retry = !paused && (result.reason === "timeout" || result.reason === "unreachable" || result.reason === "proxy");
  useEffect(() => {
    if (!retry) return;
    const controller = new AbortController();
    const { signal } = controller;
    const path = "/api/mcp/servers/" + encodeURIComponent(server.name);
    let pending = false;
    let delay = 15_000;
    let timer: ReturnType<typeof setTimeout>;
    const recheck = async () => {
      if (pending || signal.aborted) return;
      pending = true;
      clearTimeout(timer);
      let enabling = false;
      try {
        const next: ProbeResult = await api(path + "/test", { method: "POST", headers: { "x-mcp-recheck": "1" }, signal });
        if (signal.aborted) return;
        if (next.ok && result.activate && !server.enabled) {
          const current = await api("/api/mcp/servers", { signal });
          const found = current.servers?.find((entry: McpServerListing) => entry.name === server.name);
          if (signal.aborted || !found || found.url !== server.url || found.managedBy || found.enabled) return;
          enabling = true;
          const updated = await api(path, { method: "PATCH", body: JSON.stringify({ enabled: true }), signal });
          if (!signal.aborted) receive.current(next, updated.servers);
          return;
        }
        if (next.ok || next.reason !== result.reason) {
          receive.current(next);
          return;
        }
      } catch {
        if (signal.aborted) return;
        if (enabling) {
          receive.current({ ok: false, error: t("mcp.network.unverified") });
          return;
        }
      }
      pending = false;
      delay = Math.min(delay * 2, 60_000);
      timer = setTimeout(recheck, delay);
    };
    timer = setTimeout(recheck, delay);
    window.addEventListener("online", recheck);
    return () => {
      controller.abort();
      clearTimeout(timer);
      window.removeEventListener("online", recheck);
    };
  }, [retry, server.name, server.url, server.enabled, result]);
  return <details className="mt-2 text-[12px] text-ink-secondary" data-mcp-diagnostics="">
    <summary className="cursor-pointer">{t("mcp.network.details")}</summary>
    {result.route && <p>{t(`mcp.network.${result.route}`)}</p>}
    {result.status && <p>HTTP {result.status}</p>}
    <p>{t(result.reason === "protocol" ? "mcp.network.noTools" : "mcp.network.unverified")}</p>
    {retry && <p>{t("mcp.network.retry")}</p>}
  </details>;
}
