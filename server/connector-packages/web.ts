import { randomUUID } from "node:crypto";
import { z } from "zod";
import type { BrowserService, BrowserTarget } from "../browser/service.ts";
import type { ToolResult } from "../browser/shape.ts";
import { webStep } from "./web-step.ts";

const selector = z.string().regex(/^#[a-zA-Z][a-zA-Z0-9_-]{0,63}$/);
const field = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/).refine(name => !Object.hasOwn(Object.prototype, name));
const declaration = z.strictObject({
  url: z.string().max(480).refine(raw => {
    const url = URL.parse(raw);
    return !!url && (url.protocol === "https:" || url.protocol === "http:" && url.hostname === "127.0.0.1" && !!url.port)
      && raw === url.origin + url.pathname;
  }),
  account: selector,
  query: selector,
  fields: z.record(field, selector).optional(),
  submit: selector.optional(),
  success: selector.optional(),
}).refine(web => {
  const ids = [web.account, web.query];
  if (web.fields || web.submit || web.success) {
    if (!web.fields || !web.submit || !web.success) return false;
    const fields = Object.values(web.fields);
    if (!fields.length || fields.length > 10) return false;
    ids.push(...fields, web.submit, web.success);
  }
  return new Set(ids).size === ids.length;
});
export const webDeclaration = declaration.refine(web => web.url.startsWith("https://"));
export type WebDeclaration = z.infer<typeof webDeclaration>;
export const webInput = z.union([
  z.strictObject({ action: z.enum(["status", "query"]) }),
  z.strictObject({ action: z.enum(["fill", "submit"]), values: z.record(field, z.string().max(2000)) }),
]);
export type WebInput = z.infer<typeof webInput>;
export interface WebGrant { url: string; account: string; write: boolean }
export interface WebContext {
  browser: Pick<BrowserService, "agentRpc">;
  target: BrowserTarget;
  grant(): WebGrant | undefined;
  approve(summary: { url: string; account: string; values: Record<string, string>; button: string }): Promise<boolean>;
}
const result = z.strictObject({
  status: z.enum(["ready", "takeover", "denied", "read", "filled", "cancelled", "confirmed", "unknown"]),
  text: z.string().max(8000).optional(),
});
export type WebResult = z.infer<typeof result>;
const page = z.object({ tab: z.string().nullable(), url: z.string().nullable(), heldByPerson: z.boolean() });

export async function runWeb(context: WebContext, config: WebDeclaration, input: WebInput): Promise<WebResult> {
  const parsed = declaration.safeParse(config);
  const request = webInput.safeParse(input);
  if (!parsed.success || !request.success) return { status: "denied" };
  const web = parsed.data;
  const operation = request.data;
  const values = "values" in operation ? operation.values : undefined;
  if (values && (!web.fields || Object.keys(web.fields).length !== Object.keys(values).length
    || Object.keys(web.fields).some(key => !Object.hasOwn(values, key)) || JSON.stringify(values).length > 16000)) return { status: "denied" };
  const grant = context.grant();
  const account = grant?.account;
  const allowed = () => {
    const current = context.grant();
    return !!account?.trim() && account.length <= 256 && current?.url === web.url && current.account === account
      && (!values || current.write === true);
  };
  if (!account || grant.url !== web.url || !allowed()) return { status: "denied" };
  const guard = () => {
    if (!allowed()) throw new Error("Web access changed");
  };
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    guard();
    const response = await context.browser.agentRpc(context.target, "tools/call", { name, arguments: args }, guard) as ToolResult;
    guard();
    const part = response.content[0];
    if (response.isError || part?.type !== "text") throw new Error("Browser unavailable");
    return part.text;
  };
  let dispatched = false;
  try {
    const status = async () => page.parse(JSON.parse(await call("agent_browser_status")));
    let view = await status();
    if (!view.heldByPerson && view.url !== web.url && !values) {
      await call("agent_browser_open", { tab: "new", url: web.url });
      view = await status();
    }
    if (view.heldByPerson || view.url !== web.url || !view.tab) return { status: "takeover" };
    const tab = view.tab;
    const nonce = randomUUID();
    const step = async (action: WebInput["action"] | "review") => result.parse(JSON.parse(await call("agent_browser_eval", {
      tab, world: "isolated", expression: webStep({ web, account, action, values, nonce }),
    })));
    if (operation.action !== "submit") return await step(operation.action);
    const review = await step("review");
    if (review.status !== "ready" || !review.text) return { status: review.status === "unknown" ? "unknown" : "takeover" };
    if (await context.approve({ url: web.url, account, values: { ...operation.values }, button: review.text }) !== true)
      return { status: "cancelled" };
    guard();
    const current = await status();
    if (current.heldByPerson || current.tab !== tab || current.url !== web.url) return { status: "takeover" };
    dispatched = true;
    return await step("submit");
  } catch {
    return { status: dispatched ? "unknown" : allowed() ? "takeover" : "denied" };
  }
}
