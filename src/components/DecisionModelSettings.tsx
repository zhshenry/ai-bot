import { api, type ConfigStatus } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { t } from "@/lib/i18n";
import { ConnectionCard, type ServiceProvider } from "./ai-services/ConnectionCard";
import { SettingRow, SettingsGroup, SettingsRows, Switch } from "./SettingsPrimitives";
import { useState } from "react";

export function DecisionModelSettings({ showDescription = true }: { showDescription?: boolean }) {
  const config = useStoreSelector((state) => state.config), dispatch = useStoreDispatch();
  const decider = config?.decider;
  const [busy, setBusy] = useState(false), [error, setError] = useState("");
  const providers: ServiceProvider[] = [{ provider: "jev", name: "TypeSafe Jev", url: "https://api.typesafe.ai", model: "jev-latest" }];
  const configured = config?.savedKeys?.jevApiKey?.configured === true || (decider?.provider === "jev" && decider.configured);
  const save = async (patch: object) => {
    const next = await api<ConfigStatus>("/api/config", { method: "PUT", body: JSON.stringify({ decider: patch }) });
    dispatch({ type: "configStatus", config: next });
  };
  const toggle = async (patch: object) => {
    setBusy(true); setError("");
    try { await save(patch); } catch (cause) { setError(cause instanceof Error ? cause.message : String(cause)); }
    finally { setBusy(false); }
  };
  return <SettingsGroup label={t("aiServices.decisions")} description={showDescription ? t("aiServices.decisionsLine") : undefined} block="routing">
    <SettingsRows>
      <ConnectionCard id="jev" title={t("aiServices.connection")} providers={providers} configured={configured} hasKey={configured} focusKeys={["jev"]}
        connection={{ provider: "jev", url: decider?.baseUrl || providers[0]!.url, model: decider?.model || providers[0]!.model }}
        onSave={(draft) => save({ provider: "jev", baseUrl: draft.url, model: draft.model, ...(draft.key ? { key: draft.key } : {}) })}
        onRemove={() => save({ key: "" })}
        onTest={async () => { const result = await api<{ ok: boolean; latencyMs?: number; reason?: string }>("/api/decider/test", { method: "POST", body: JSON.stringify({ provider: "jev" }) }); if (!result.ok) throw new Error(t("aiServices.testFailed", { reason: result.reason ?? "" })); return t("decider.test.ok", { ms: String(result.latencyMs ?? 0) }); }} />
        <SettingRow title={t("aiServices.enableDecisions")} message={error ? <span role="alert" className="text-danger">{error}</span> : undefined}>
          <Switch checked={decider?.enabled === true} disabled={!configured || busy} aria-label={t("aiServices.enableDecisions")} onClick={() => void toggle({ enabled: !decider?.enabled })} />
        </SettingRow>
        <SettingRow title={t("decider.jobs.roomRouting")} subtitle={t("decider.jobs.roomRoutingDetail")}>
          <Switch checked={decider?.enabled === true && decider.jobs.roomRouting} disabled={!decider?.enabled || busy} aria-label={t("decider.jobs.roomRouting")} onClick={() => void toggle({ jobs: { roomRouting: !decider?.jobs.roomRouting } })} />
        </SettingRow>
    </SettingsRows>
  </SettingsGroup>;
}
