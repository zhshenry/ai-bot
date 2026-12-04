import { useId, useState } from "react";
import { Check, ChevronRight, Loader2 } from "lucide-react";
import { api, type InstanceInfo } from "@/state/store";
import { useStoreActions } from "@/state/store-select";
import { t } from "@/lib/i18n";
import { nativeCliName } from "@/lib/native-cli-name";
import type { NativeAppDefinition } from "../../shared/native-cli";
import { InstanceProviderMark } from "./ProviderIcons";
import { NativeCliSetup, nativeCliStatus } from "./NativeCliSettings";
import { SettingsLook } from "./SettingsPrimitives";

export function NativeCliAppCard({ definition, instance, onHost = false }: {
  definition: NativeAppDefinition; instance?: InstanceInfo; onHost?: boolean;
}) {
  const setupId = useId();
  const { refreshInstances } = useStoreActions();
  const [open, setOpen] = useState(false), [busy, setBusy] = useState(false), [error, setError] = useState("");
  const connected = instance?.cliConnected === true;
  const name = nativeCliName(definition.name);
  const version = instance?.snapshot.version?.match(/\d+\.\d+(?:\.\d+)?(?:[-+][\w.-]+)?/)?.[0];
  const description = instance ? `${version ? `v${version} · ` : ""}${nativeCliStatus(instance)}` : t("nativeCli.checking");
  const connect = async () => {
    if (!instance || busy) return;
    setBusy(true);setError("");
    try {
      await api(`/api/instances/${encodeURIComponent(instance.instanceId)}`, { method: "PATCH", body: JSON.stringify({ cliConnected: !connected }) });
      await refreshInstances({ reportErrors: true });
    } catch (error) { setError(error instanceof Error ? error.message : String(error));setOpen(true); }
    finally { setBusy(false); }
  };
  const rescan = async () => {
    if (busy) return;
    setBusy(true);setError("");
    try { await refreshInstances({ reportErrors: true }); }
    catch (error) { setError(error instanceof Error ? error.message : String(error)); }
    finally { setBusy(false); }
  };
  return <div data-app-tile={`cli-${definition.instanceId}`} data-native-cli={definition.driverKind} data-native-source={definition.source} data-cli-connected={connected}
    className="flex min-w-0 flex-col rounded-xl px-2 py-2 transition-colors hover:bg-raised/40">
    <div className="flex items-center gap-3">
      <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-control/70" aria-hidden="true">
        {instance && <InstanceProviderMark instance={instance} size={28} />}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <span title={name} className="truncate text-[14px] font-semibold leading-5 text-ink">{name}</span>
          {connected && <Check size={13} strokeWidth={2.5} className="shrink-0 text-success" aria-label={t("apps.connected")} />}
        </div>
        <p className="truncate text-[13px] leading-[18px] text-ink-secondary" title={description}>{description}</p>
      </div>
      <button type="button" data-cli-connect disabled={busy || !instance} aria-busy={busy || undefined}
        aria-label={t(connected ? "nativeCli.disconnectApp" : "nativeCli.connectApp", { name })} onClick={() => void connect()}
        className="inline-flex h-7 min-w-[64px] shrink-0 items-center justify-center gap-2 rounded-full bg-control/80 px-3 text-[13px] font-medium leading-5 text-ink hover:bg-raised-hover disabled:opacity-40">
        {busy ? <Loader2 size={14} className="animate-spin" aria-hidden="true" /> : t(connected ? "connectors.disconnect" : "connectors.action.connect")}
      </button>
    </div>
    {instance && <div className="min-w-0 ps-[52px]">
      {error && <p role="alert" className="mt-1.5 text-[12px] leading-4 text-danger">{error}</p>}
      <button type="button" data-cli-details aria-expanded={open} aria-controls={setupId} onClick={() => setOpen(!open)}
        className="mt-1 inline-flex items-center gap-1 text-[12px] leading-5 text-ink-secondary hover:text-ink">
        <ChevronRight size={12} aria-hidden="true" className={open ? "rotate-90" : ""} />{t("nativeCli.appDetails")}
      </button>
      {open && <div id={setupId} className="min-w-0 pt-2">
        <button type="button" disabled={busy} onClick={() => void rescan()} className="ui-button ui-button-sm mb-3">{t("nativeCli.rescan")}</button>
        <SettingsLook.Provider value={true}><div data-settings-look="simple"><NativeCliSetup instance={instance} onHost={onHost} className="px-0 pb-1" /></div></SettingsLook.Provider>
      </div>}
    </div>}
  </div>;
}
