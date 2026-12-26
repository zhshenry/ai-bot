import { createContext, useEffect, useRef, useState } from "react";
import { t } from "@/lib/i18n";
import { api } from "@/state/api";
import { isEnterpriseConnectorId, type ConnectorPackageStatus } from "../../shared/connector-packages";
export { availableUpdate } from "./ConnectorPackage";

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
  const ready = (enabled || enterpriseEnabled)
    && (!enabled || external.ready)
    && (!enterpriseEnabled || enterprise.ready);
  return {
    versions: { ...external.versions, ...enterprise.versions },
    ready,
    record: (id: string, status: ConnectorPackageStatus) => (isEnterpriseConnectorId(id) ? enterprise : external).record(id, status),
  };
}

export type ProductSource = {
  id: string;
  name: string;
  desktop: boolean;
  connected: boolean;
  partial?: boolean;
};

export const ProductSources = createContext<{ product: string; sources: ProductSource[] } | undefined>(undefined);

export function ProductWays({ sources }: { sources: ProductSource[] }) {
  const connected = sources.filter(source => source.connected).length;
  const ways = t("hub.ways", { count: sources.length });
  return <>{ways} · {connected ? t("hub.waysConnected", { count: connected }) : t("apps.detail.disconnected")}</>;
}
