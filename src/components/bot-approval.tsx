import { useState, type ComponentProps, type ReactNode } from "react";

import { useOwnerOrAdmin } from "@/lib/use-owner-or-admin";
import { currentTaskBot, threadApprovalModes, type Bot } from "@/state/store";
import { useStoreDispatch, useStoreSelector } from "@/state/store-select";
import { approvalModeFor, type ApprovalMode } from "../../shared/approval-mode";
import type { ApprovalModeSelector } from "./ApprovalModeSelector";
import { CommandAllowlistDialog } from "./lazy-screens";
import { useDesktopCapabilities } from "./DesktopCapabilities";
import { LocalComputerAutoWarning } from "./LocalComputerAutoWarning";

export type ApprovalChoice = ComponentProps<typeof ApprovalModeSelector>;

export function useBotApproval(bot: Bot | undefined): { choice: ApprovalChoice | undefined; dialogs: ReactNode } {
  const dispatch = useStoreDispatch(), instances = useStoreSelector((state) => state.instances);
  const { capabilities } = useDesktopCapabilities();
  const ownerOrAdmin = useOwnerOrAdmin();
  const remoteClient = window.ogb?.remoteClient?.active === true;
  const [warning, setWarning] = useState<{ botId: string } | null>(null);
  const [allowlist, setAllowlist] = useState<{ botId: string; botName: string } | null>(null);
  const active = bot ? currentTaskBot(bot, bot.mainThreadId ?? bot.threadId) : undefined;
  const engine = active ? instances.find((instance) => instance.instanceId === active.modelSelection.instanceId) : undefined;
  const trusted = Boolean(!remoteClient && window.ogb?.approvals && capabilities.host.packaged);
  const onSelect = (mode: ApprovalMode) => {
    if (!bot || (mode === approvalModeFor(bot) && threadApprovalModes(bot).every(saved => saved === mode))) return;
    if (mode === "custom" && !trusted) return;
    if (mode === "auto" && bot.computer === "local") {
      setWarning({ botId: bot.id });
      return;
    }
    dispatch({ type: "updateBot", botId: bot.id, patch: { approvalMode: mode, applyToAllThreads: true } });
  };
  const choice: ApprovalChoice | undefined = bot && active && !remoteClient ? {
    approvalMode: approvalModeFor(active),
    providerName: bot.name,
    driverKind: engine?.driverKind ?? "",
    onSelect,
    busy: Boolean(bot.busy),
    trustedModesAvailable: trusted,
    onManageCommandAllowlist: ownerOrAdmin === true ? () => setAllowlist({ botId: bot.id, botName: bot.name }) : undefined,
  } : undefined;
  const dialogs = (
    <>
      {allowlist && <CommandAllowlistDialog key={allowlist.botId} {...allowlist} onClose={() => setAllowlist(null)} />}
      <LocalComputerAutoWarning
        open={warning !== null}
        onCancel={() => setWarning(null)}
        onConfirm={() => {
          if (warning) {
            dispatch({ type: "updateBot", botId: warning.botId, patch: { approvalMode: "auto", acknowledgeLocalAuto: true, applyToAllThreads: true } });
          }
          setWarning(null);
        }}
      />
    </>
  );
  return { choice, dialogs };
}
