import { z } from "zod";

export const BATCH_TOOL = "agent_browser_batch";

const selector = z.string().trim().min(1).max(1024);
const text = z.string().min(1).max(4000);
const step = z.union([
  z.strictObject({ action: z.literal("open"), url: z.string().max(8192).url({ protocol: /^https?$/ }) }),
  z.strictObject({ action: z.literal("fill"), selector, text }),
  z.strictObject({ action: z.enum(["click", "wait_for_selector", "get_text"]), selector }),
  z.strictObject({ action: z.literal("wait_for_text"), text }),
  z.strictObject({ action: z.literal("snapshot") }),
]);
const input = z.strictObject({ steps: z.array(step).min(2).max(8) });
const { $schema: _schema, ...inputSchema } = z.toJSONSchema(input);
const tool = {
  name: BATCH_TOOL,
  description: "Run 2–8 known steps in order in the active browser, e.g. fill a search box, click search, wait_for_selector, get_text. Use CSS selectors. Stops on failure. Use individual tools for sign-in, uploads, confirmations, submissions and actions that need the preceding result.",
  inputSchema,
};

export function withBatchTool(list: unknown): unknown {
  if (!list || typeof list !== "object" || !("tools" in list) || !Array.isArray(list.tools)) return list;
  return { ...list, tools: [...list.tools, tool] };
}

type Answer = { isError?: boolean; content?: Array<{ type: string; text?: string }> };

export async function runBatch(args: unknown, held: () => boolean, call: (params: unknown) => Promise<unknown>) {
  const parsed = input.safeParse(args);
  const lines: string[] = [];
  const fail = (reason: string) => ({ isError: true, content: [{ type: "text", text: [reason, ...lines].join("\n") }] });
  if (!parsed.success) return fail("Invalid batch. Provide 2–8 supported steps with only their required fields. Nothing ran.");
  const deadline = Date.now() + 45_000;
  for (const [index, { action, ...params }] of parsed.data.steps.entries()) {
    const label = `Step ${index + 1} (${action})`;
    if (held()) return fail(`${label} stopped because a person took control. Wait for hand-back and inspect the page.`);
    if (Date.now() >= deadline) return fail(`${label} did not run because the batch timed out. Check prior steps before continuing.`);
    const answer = await call({ name: `agent_browser_${action}`, arguments: params }) as Answer;
    const output = answer.content?.filter(part => part.type === "text").map(part => part.text).join("\n") ?? "";
    const summary = output.length > 3600 ? output.slice(0, 3600) + "… [truncated]" : output;
    if (answer.isError) return fail(`${label} failed. Later steps did not run. ${summary}`);
    lines.push(`${label}: ${summary}`);
  }
  return { content: [{ type: "text", text: lines.join("\n") }] };
}
