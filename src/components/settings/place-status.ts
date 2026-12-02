import { t } from "@/lib/i18n";
import { localComputerDisabledReason } from "@/lib/local-computer";

export type StatusTone = "success" | "warning" | null;
export type Status = { tone: StatusTone; text: string; detail?: string };

/** Finding a CLI's program and its local configuration is not a signed-in or connected claim. */
export function cliStatus(admin: boolean, ready: number, total: number, found: boolean): Status {
  if (!admin) return { tone: null, text: t("settings.glance.aiAdmin") };
  if (total === 0) return { tone: null, text: t("nativeCli.checking") };
  if (ready > 0) return { tone: "success", text: t("settings.glance.aiDetected", { ready, total }) };
  return { tone: "warning", text: t(found ? "nativeCli.notConfigured" : "nativeCli.noPrograms") };
}

const LOCAL_CONTROL_PLATFORMS: ReadonlySet<string> = new Set(["win32", "linux"]);

/** Whether this page is a computer whose screen, keyboard and mouse a bot can be given, and that said what it can do. */
export function screenControlHere(capabilities: DesktopCapabilities): boolean {
  return LOCAL_CONTROL_PLATFORMS.has(capabilities.host?.platform)
    && Boolean(capabilities.localComputer)
    && capabilities.localComputer.reasonCode !== "remote-server";
}

function screenControlReason(capabilities: DesktopCapabilities): string {
  if (capabilities.host.platform === "win32" && capabilities.localComputer.reasonCode === "cua-driver-blocked") {
    return t("computer.windows.blocked");
  }
  return localComputerDisabledReason({ capabilities, providerSupportsLocal: true }) ?? t("computer.windows.title");
}

export function screenControlStatus(capabilities: DesktopCapabilities, ready: boolean): Status {
  if (!ready) return { tone: null, text: t("common.checking") };
  if (capabilities.localComputer.available) return { tone: "success", text: t("settings.glance.screenRunning") };
  return { tone: "warning", text: t("settings.glance.screenStopped"), detail: screenControlReason(capabilities) };
}

