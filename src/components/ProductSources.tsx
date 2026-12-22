import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { ChevronDown, CircleArrowUp, Monitor, SquareTerminal } from "lucide-react";
import { t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { api } from "@/state/api";
import { isEnterpriseConnectorId, type ConnectorPackageStatus } from "../../shared/connector-packages";
import { availableUpdate, useConnectorPackage } from "./ConnectorPackage";
export { availableUpdate };

type Versions = Record<string, ConnectorPackageStatus>;

function useSourceVersions(source: "public" | "enterprise", enabled: boolean, refresh: number, force: number) {
  const [versions, setVersions] = useState<Versions>({});
  const [ready, setReady] = useState(false);
  const changed = useRef<Versions>({});
  const lastForce = useRef(0);
  useEffect(() => {
    if (!enabled) {
      setReady(false);
      setVersions({});
      return;
    }
    changed.current = {};
    const manual = lastForce.current !== force;
    lastForce.current = force;
    const controller = new AbortController();
    const { signal } = controller;
    const url = "/api/connector-packages?includeAvailable=1&source=" + source + (manual ? "&refresh=1" : "");
    void api<{ packages: Versions }>(url, { signal, background: true, timeoutMs: 45000 })
      .then(result => {
        if (signal.aborted || !result.packages) return;
        setVersions({ ...result.packages, ...changed.current });
        setReady(true);
      })
      .catch(() => {
        if (signal.aborted) return;
        setVersions({ ...changed.current });
        setReady(true);
      });
    return () => controller.abort();
  }, [enabled, refresh, source, force]);
  const record = (id: string, status: ConnectorPackageStatus) => {
    changed.current[id] = status;
    setVersions(previous => ({ ...previous, [id]: status }));
  };
  return { versions: enabled ? versions : {}, ready, record };
}

export function useCatalogVersions(enabled: boolean, refresh: number, enterpriseEnabled = false, force = 0) {
  const external = useSourceVersions("public", enabled, refresh, force);
  const enterprise = useSourceVersions("enterprise", enterpriseEnabled, refresh, force);
  return {
    versions: { ...external.versions, ...enterprise.versions },
    ready: external.ready,
    record: (id: string, status: ConnectorPackageStatus) => (isEnterpriseConnectorId(id) ? enterprise : external).record(id, status),
  };
}

type Source = {
  id: string;
  name: string;
  desktop: boolean;
  connected: boolean;
  partial?: boolean;
  select(): void;
};

export const ProductSources = createContext<{
  product: string; selected: string; sources: Source[]; versions: Versions; enabled?: boolean; ready: boolean;
} | undefined>(undefined);

export function ProductHeading({ name }: { name: string }) {
  const product = useContext(ProductSources);
  if (!product) return <>{name}</>;
  const selected = product.sources.find(row => row.id === product.selected);
  return <>{product.product}<span className="block text-[12px] font-normal leading-5 text-ink-secondary">
    {t("hub.selectedSource", { source: t(selected?.desktop ? "hub.sourceDesktop" : "hub.sourceCli") })}
  </span></>;
}

export function ProductSourceRows({ children }: { children: ReactNode }) {
  const product = useContext(ProductSources);
  const connector = useConnectorPackage();
  if (!product) return <>{children}</>;
  return <div className="divide-y divide-hairline overflow-hidden rounded-[14px] border border-hairline bg-menu">
    {product.sources.map(source => {
      const active = source.id === product.selected;
      const state = active && connector.status ? connector.status : product.versions[source.id];
      const installed = state?.installed;
      const update = availableUpdate(state, source.connected);
      const paused = installed && (!installed.enabled || installed.revoked);
      const Icon = source.desktop ? Monitor : SquareTerminal;
      return <div key={source.id}>
        <button type="button" data-product-source={source.id} value={source.id} aria-pressed={active} aria-expanded={active}
          onClick={() => { if (!active) source.select(); }}
          className={cn("flex w-full items-center gap-2 px-3 py-3 text-start hover:bg-ink/[0.05] focus-visible:outline-offset-[-3px] sm:gap-3 sm:px-4", active && "bg-ink/[0.035]")}>
          <Icon size={18} aria-hidden className="shrink-0 max-[375px]:hidden" />
          <span className="flex min-w-0 flex-1 flex-col gap-x-3 sm:flex-row sm:items-center sm:justify-between">
            <span className="min-w-0">
              <span className="block text-[14px] font-semibold text-ink">{t(source.desktop ? "hub.sourceDesktop" : "hub.sourceCli")}</span>
              <span className="block break-words text-[12px] max-sm:hidden">{source.name}</span>
            </span>
            {product.enabled && <span data-source-version dir="ltr" className={cn("flex flex-wrap items-center gap-1 break-all text-[12px] tabular-nums", update && "text-accent-text")}>
              {update && <CircleArrowUp size={14} aria-hidden />}
              {installed ? <>v{installed.version}</> : !state ? t(product.ready ? "package.checkFailed" : "common.checking")
                : t(state.removed ? "package.removed" : source.connected && state.configured ? "package.legacy" : "package.notInstalled")}
              {update && <> → v{update}</>}
            </span>}
          </span>
          <span className={cn("max-w-[42%] rounded-full px-2 py-0.5 text-[12px] font-medium",
            paused || !source.connected ? "bg-ink/[0.06]" : source.partial ? "bg-accent/10 text-accent-text" : "bg-success/10 text-success")}>
            {t(installed?.revoked ? "package.revoked" : paused ? "package.disabled" : source.partial ? "hub.partial"
              : source.connected ? "apps.connected" : "apps.detail.disconnected")}
          </span>
          <ChevronDown size={15} aria-hidden className={cn("shrink-0", active && "rotate-180 text-accent-text")} />
        </button>
        {active && <div className="min-w-0 space-y-2">{children}</div>}
      </div>;
    })}
  </div>;
}
