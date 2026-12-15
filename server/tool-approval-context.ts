import type { WireMessage } from "../shared/wire.ts";
import type { ApprovalInstruction } from "./contracts.ts";
import { workOrigin } from "./peer-provenance.ts";

export function toolApprovalContext(messages: readonly WireMessage[]): ApprovalInstruction[] {
  return messages.filter(message => !message.automated && !message.from && !message.runRecovery && !message.roomRequest
    && workOrigin(message).kind === "user").map(message => ({ source: "user-instruction", messageId: message.id, text: message.text! }));
}
