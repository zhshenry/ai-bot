export type WelinkSendState = "sending" | "not_started" | "rejected" | "cli_reported_success" | "unknown";
export type WelinkObservation = "matched" | "missing" | "unavailable";
export interface WelinkSendReceipt {
  state: WelinkSendState;
  time: number;
  account?: string;
  observation?: WelinkObservation;
  checkedAt?: number;
  duplicate?: boolean;
}

export function isWelinkSend(tool: string, input: unknown) {
  return tool === "WELINK_WRITE" && input !== null && typeof input === "object" && "service" in input && input.service === "im" &&
    "subcommand" in input && (input.subcommand === "send-to-user" || input.subcommand === "send-to-group");
}

export function welinkSendFields(input: unknown) {
  if (!isWelinkSend("WELINK_WRITE", input)) return;
  const { args, subcommand } = input as { args?: unknown; subcommand: string };
  if (!Array.isArray(args) || !args.every(arg => typeof arg === "string" && !arg.includes("\0"))) return;
  const group = subcommand === "send-to-group";
  const target = group ? "--group-id" : "--receiver";
  const fields = new Map<string, string>();
  for (let i = 0; i < args.length; i++) {
    const arg = args[i] as string, split = arg.indexOf("=");
    const key = split < 0 ? arg : arg.slice(0, split);
    const value = split < 0 ? args[++i] : arg.slice(split + 1);
    if ((key !== target && key !== "--text") || fields.has(key) || !value?.trim() || value.startsWith("--")) return;
    fields.set(key, value);
  }
  const recipient = fields.get(target), text = fields.get("--text");
  if (!recipient || !text || recipient.length > 256 || /^[-@]|[\s,;]/.test(recipient) || text.length > 20_000) return;
  return { group, recipient, text };
}
