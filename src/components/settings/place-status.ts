import { localizeComputerProblem } from "@/lib/computer-messages";
import { t } from "@/lib/i18n";
import { localComputerDisabledReason } from "@/lib/local-computer";

export type StatusTone = "success" | "warning" | null;
export type Status = { tone: StatusTone; text: string; detail?: string };

export interface PrivateDesktopStatus {
  runtime: string | null;
  daemonUp: boolean;
  image: boolean;
  ready: boolean;
  problem: string | null;
  mode: "shared" | "per-bot" | "pool";
}

export type PrivateDesktop =
  | { state: "checking" | "failed" }
  | { state: "known"; status: PrivateDesktopStatus };

/** Finding a CLI's program and its local configuration is not a signed-in or connected claim. */
export function cliStatus(admin: boolean, ready: number, total: number, found: boolean): Status {
  if (!admin) return { tone: null, text: t("settings.glance.aiAdmin") };
  if (total === 0) return { tone: null, text: t("nativeCli.checking") };
  if (ready > 0) return { tone: "success", text: t("settings.glance.aiDetected", { ready, total }) };
  return { tone: "warning", text: t(found ? "nativeCli.notConfigured" : "nativeCli.notFound") };
}

export function privateDesktopStatus(view: PrivateDesktop): Status {
  if (view.state !== "known") {
    return { tone: null, text: t(view.state === "failed" ? "vm.main.statusUnavailable" : "common.checking") };
  }
  const { status } = view;
  // In per-bot mode no shared desktop exists, so ready stays false while every bot can still get its own.
  const ready = status.mode === "per-bot"
    ? status.daemonUp && status.image && status.runtime !== "container"
    : status.ready;
  if (ready) return { tone: "success", text: t("vm.main.ready") };
  return {
    tone: null,
    text: t(status.runtime ? "settings.desktops.needsSetup" : "settings.ai.notSetUp"),
    detail: localizeComputerProblem(status.problem) || t("vm.main.notReady"),
  };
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

