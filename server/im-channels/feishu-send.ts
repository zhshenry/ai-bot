import { randomUUID } from "node:crypto";
import { z } from "zod";
import { redactSecretsInText } from "../redact.ts";

export const sendDefinition = {
  name: "feishu_send", label: "Feishu",
  description: "Send a private text as the Feishu app to this Bot's paired account after the local user's explicit approval. Never sends as the user. If multiple accounts, ask which suffix to use. One submission per turn. For scheduled output use the paired account's scheduled results switch instead.",
  parameters: { type: "object", required: ["text"], additionalProperties: false, properties: {
    text: { type: "string", minLength: 1, maxLength: 1500 },
    suffix: { type: "string", description: "Last 8 characters of a paired account, only when specified by the user." },
  } },
};

const request = z.object({
  text: z.string().trim().min(1).max(1500).regex(/^[^\u202a-\u202e\u2066-\u2069]+$/)
    .refine(text => Array.from(text).every(char => char >= " " || char === "\t" || char === "\n")),
  suffix: z.string().min(1).max(8).optional(),
}).strict();

type Target = { openId: string };
export function sendRunner(list: () => Target[], preview: (suffix: string, text: string) => string,
  send: (id: string, text: string, uuid: string) => Promise<void>) {
  let attempted = false;
  return async (input: unknown, signal: AbortSignal, approve: (preview: string) => Promise<boolean>) => {
    const fail = (text: string) => ({ ok: false, text });
    const parsed = request.safeParse(input);
    if (!parsed.success || redactSecretsInText(parsed.data.text) !== parsed.data.text) return fail("Use plain text without secrets, up to 1500 characters.");
    const { text, suffix } = parsed.data;
    const targets = list();
    const matches = targets.filter(item => !suffix || item.openId.slice(-8) === suffix);
    if (!targets.length) return fail("No connected paired Feishu recipient for this Bot.");
    if (matches.length !== 1) return fail("Ask the user to select one paired Feishu account by suffix: " + targets.map(item => item.openId.slice(-8)).join(", "));
    if (attempted || signal.aborted) return fail("Do not repeat this send.");
    attempted = true;
    const target = matches[0]!;
    if (!await approve(preview(target.openId.slice(-8), text))) return fail("Sending was not approved. Do not retry.");
    if (signal.aborted || !list().includes(target)) return fail("Recipient or access changed. No message sent.");
    try {
      await send(target.openId, text, randomUUID());
      return { ok: true, text: "Feishu accepted the message. Read status unknown." };
    } catch {
      return fail("Feishu delivery unverified. Check the private chat and app permissions. Never automatically retry.");
    }
  };
}
