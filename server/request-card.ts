import type { RuntimeEvent } from "../shared/runtime-events.ts";
import type { OptionCardData } from "../shared/wire.ts";

type RequestOpened = Extract<RuntimeEvent, { type: "request.opened" }>;
type RequestCardContext = Pick<OptionCardData, "commandAllowlist" | "allowKey" | "held" | "heldCode"> & {
  permission: boolean;
  guestDriven: boolean;
};

export function runtimeRequestCardFields(event: RequestOpened, context: RequestCardContext): Omit<OptionCardData, "title"> {
  const { permission, guestDriven } = context;
  const questions = event.questions?.length ? event.questions : undefined;
  return {
    subtitle: event.reviewReason && event.summary.startsWith(event.reviewReason + "\n\n")
      ? event.summary.slice(event.reviewReason.length + 2) : event.summary,
    ...(event.summaryCode ? {
      summaryCode: event.summaryCode,
      ...(event.summaryParams ? { summaryParams: event.summaryParams } : {}),
    } : {}),
    options: event.choices?.length ? event.choices : permission ? ["Allow", "Deny"] : [],
    requestId: event.requestId,
    requestType: permission ? "permission" : "question",
    tool: permission ? event.tool : undefined,
    questionRequest: questions
      ? {
          version: 1,
          questions,
          ...(event.origin === "output" ? { origin: "output" as const } : {}),
          ...(event.sourceApp ? { sourceApp: event.sourceApp } : {}),
          ...(event.actionUrl ? { actionUrl: event.actionUrl } : {}),
        }
      : undefined,
    commandAllowlist: context.commandAllowlist,
    allowKey: context.allowKey,
    // A guest's turn cannot leave a session grant behind.
    allowSession: permission && event.allowSession && !event.requiresExplicitApproval && !guestDriven ? true : undefined,
    held: event.reviewReason ?? context.held,
    boundProject: event.boundProject,
    heldCode: event.reviewReason ? undefined : context.heldCode,
    approvalScope: event.approvalScope,
  };
}
