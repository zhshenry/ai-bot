import { useEffect, useState } from "react";
import { Loader2 } from "lucide-react";
import { computerInventoryRequest } from "@/lib/computer-requests";
import { nativeCli, NATIVE_CLIS } from "../../../shared/native-cli";
import { t } from "@/lib/i18n";
import { placeOffered } from "@/lib/place";
import { serverFetch } from "@/lib/relay-server";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { useDesktopCapabilities } from "../DesktopCapabilities";
import { SettingRow, SettingsGroup, SettingsLinkRow, SettingsRows, StatusDot } from "../SettingsPrimitives";
import { cliStatus, privateDesktopStatus, screenControlHere, screenControlStatus, type PrivateDesktop, type PrivateDesktopStatus, type Status } from "./place-status";
import { useSettingsShell } from "./settings-shell";

function StatusWord({ tone, text }: Status) {
  return <><StatusDot tone={tone} />{text}</>;
}

async function readPrivateDesktop(signal: AbortSignal): Promise<PrivateDesktop> {
  const response = await serverFetch(...computerInventoryRequest("status", signal));
  if (!response.ok) return { state: "failed" };
  const status: Partial<PrivateDesktopStatus> | null = await response.json().catch(() => null);
  return status && (typeof status.runtime === "string" || status.runtime === null)
    ? { state: "known", status: status as PrivateDesktopStatus }
    : { state: "failed" };
}

/** The private desktop's state: read when the page opens, and again when the person comes back to the window. */
function usePrivateDesktop(enabled: boolean): PrivateDesktop {
  const [state, setState] = useState<PrivateDesktop>({ state: "checking" });
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    let latest = 0;
    const read = () => {
      const id = ++latest;
      void readPrivateDesktop(controller.signal).then(
        (next) => { if (id === latest) setState(next); },
        () => { if (id === latest) setState({ state: "failed" }); },
      );
    };
    read();
    window.addEventListener("focus", read);
    return () => {
      latest++;
      controller.abort();
      window.removeEventListener("focus", read);
    };
  }, [enabled]);
  return state;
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
  const { ctx, go } = useSettingsShell();
  const dispatch = useStoreDispatch();
  const { capabilities, ready } = useDesktopCapabilities();
  const privateOffered = useStoreSelector((state) => placeOffered("vm", state.config));
  const privateDesktop = usePrivateDesktop(ctx.here && ctx.admin && privateOffered);
  const readyClis = useStoreSelector((state) => state.instances.filter(instance => nativeCli(instance.driverKind) && Boolean(instance.snapshot.version)).length);
  const clis = useStoreSelector(state => state.instances.length ? NATIVE_CLIS.length : 0);
  const cliFound = useStoreSelector((state) => state.instances.some(instance => nativeCli(instance.driverKind) && Boolean(instance.snapshot.version)));
  const screen = screenControlHere(capabilities) ? screenControlStatus(capabilities, ready) : null;
  const cli = cliStatus(ctx.admin, readyClis, clis, cliFound);
  const desktop = privateDesktopStatus(privateDesktop);
  return <>
    {!ctx.client && (
      <SettingsLinkRow title={t("nativeCli.title")} value={<StatusWord tone={cli.tone} text={cli.text} />}
        onClick={() => { dispatch({ type: "toggleAppSettings", open: false }); dispatch({ type: "togglePlugins", open: true, surface: "local-ai" }); }} data={{ "data-glance": "cli" }} />
    )}
    {ctx.here && screen && (
      <ScreenControlRow status={screen} canStart={ready && capabilities.host.platform === "win32" && Boolean(window.ogb?.localControl)} />
    )}
    {ctx.here && ctx.admin && privateOffered && (
      <SettingsLinkRow title={t("settings.desktops.private")} subtitle={desktop.detail} value={<StatusWord tone={desktop.tone} text={desktop.text} />}
        onClick={() => go("desktops", "desktops")} data={{ "data-glance": "private-desktop" }} />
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
