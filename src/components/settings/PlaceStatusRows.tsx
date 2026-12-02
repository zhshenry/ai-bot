import { useState } from "react";
import { Loader2 } from "lucide-react";
import { nativeApp, NATIVE_APPS } from "../../../shared/native-cli";
import { t } from "@/lib/i18n";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useDesktopCapabilities } from "../DesktopCapabilities";
import { SettingRow, SettingsGroup, SettingsLinkRow, SettingsRows, StatusDot } from "../SettingsPrimitives";
import { cliStatus, screenControlHere, screenControlStatus, type Status } from "./place-status";
import { useSettingsShell } from "./settings-shell";

function StatusWord({ tone, text }: Status) {
  return <><StatusDot tone={tone} />{text}</>;
}

function ScreenControlRow({ status, canStart }: { status: Status; canStart: boolean }) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const running = status.tone === "success";
  const start = async () => {
    setPending(true);
    setError(null);
    try {
      await window.ogb?.localControl?.retry();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : String(reason));
    } finally {
      setPending(false);
    }
  };
  return (
    <div data-glance="screen-control" className="contents">
      <SettingRow title={t("settings.glance.screenControl")} subtitle={running ? undefined : status.detail}
        message={error && <span className="text-danger">{error}</span>}>
        <span aria-live="polite" className="text-[13px] leading-5 text-ink-secondary"><StatusWord tone={status.tone} text={status.text} /></span>
        {canStart && !running && (
          <button type="button" className="ui-button" disabled={pending} onClick={() => void start()}>
            {pending && <Loader2 size={14} aria-hidden="true" className="animate-spin" />}
            {t(pending ? "computer.windows.starting" : "computer.windows.start")}
          </button>
        )}
      </SettingRow>
    </div>
  );
}

/** On this computer's own page: what AI Bot runs on, each row its state and where to deal with it. */
export function PlaceStatusRows() {
  const { ctx } = useSettingsShell();
  const dispatch = useStoreDispatch();
  const { capabilities, ready } = useDesktopCapabilities();
  const readyClis = useStoreSelector((state) => state.instances.filter(instance => nativeApp(instance.instanceId, instance.driverKind) && instance.nativeConfig && Boolean(instance.snapshot.version)).length);
  const clis = useStoreSelector(state => state.instances.length ? NATIVE_APPS.length : 0);
  const cliFound = useStoreSelector((state) => state.instances.some(instance => nativeApp(instance.instanceId, instance.driverKind) && instance.nativeConfig && Boolean(instance.snapshot.version)));
  const screen = screenControlHere(capabilities) ? screenControlStatus(capabilities, ready) : null;
  const cli = cliStatus(ctx.admin, readyClis, clis, cliFound);
  return <>
    {!ctx.client && (
      <SettingsLinkRow title={t("piAgent.cliApps")} value={<StatusWord tone={cli.tone} text={cli.text} />}
        onClick={() => { dispatch({ type: "toggleAppSettings", open: false }); dispatch({ type: "togglePlugins", open: true, surface: "local-ai" }); }} data={{ "data-glance": "cli" }} />
    )}
    {ctx.here && screen && (
      <ScreenControlRow status={screen} canStart={ready && capabilities.host.platform === "win32" && Boolean(window.ogb?.localControl)} />
    )}
  </>;
}

export function PlaceStatusGroup() {
  return <SettingsGroup label={t("settings.overview.status")} block="glance">
    <SettingsRows>
      <PlaceStatusRows />
    </SettingsRows>
  </SettingsGroup>;
}
