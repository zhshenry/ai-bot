import { t } from "@/lib/i18n";

export type CallCapabilityHelp = {
  label: string;
  reason: string;
};

const turnsNeedDesktop = (): CallCapabilityHelp => ({
  label: t("call.capability.turnsNeedDesktop"),
  reason: t("call.capability.turnsNeedDesktopReason"),
});


const turnsNeedDeepSeekKey = (): CallCapabilityHelp => ({
  label: t("call.capability.turnsNeedDeepSeekKey"),
  reason: t("call.capability.turnsNeedDeepSeekKeyReason"),
});

const turnsOnThisComputerAnyOs = (): CallCapabilityHelp => ({
  label: t("call.capability.turnsOnThisComputerAnyOs"),
  reason: t("call.capability.turnsOnThisComputerAnyOsReason"),
});

export function callCapabilityHelp(
  capabilities: DesktopCapabilities,
  speechServiceAvailable: boolean,
  missingKey: "deepseek" | null,
): CallCapabilityHelp | null {
  if (!capabilities.dictation.available) {
    switch (capabilities.dictation.reasonCode) {
      case "remote-server":
        return turnsOnThisComputerAnyOs();
      case "desktop-app-required":
      case "unsupported-platform":
        return turnsNeedDesktop();
      default:
        return {
          label: t("call.capability.unavailable"),
          reason: t("call.capability.unavailableReason"),
        };
    }
  }
  
  if (missingKey === "deepseek") return turnsNeedDeepSeekKey();
  if (!speechServiceAvailable) {
    return {
      label: t("call.capability.serviceUnavailable"),
      reason: t("call.capability.serviceUnavailableReason"),
    };
  }
  return null;
}
