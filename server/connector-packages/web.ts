import { createHash, randomUUID } from "node:crypto";
import { withWebAccess, type WebAccess } from "../browser/cdp/fetch-coordinator.ts";
import { stageWebAttachment, type StagedWebAttachment } from "./web-attachment.ts";
import { z } from "zod";
import type { BrowserService, BrowserTarget } from "../browser/service.ts";
import type { ToolResult } from "../browser/shape.ts";
import { webStep } from "./web-step.ts";
import { acknowledgeWrite, pendingWebReview, reserveWrite } from "../browser/pending-write.ts";

const sending = new Set<string>();

const selector = z.string().regex(/^#[a-zA-Z][a-zA-Z0-9_-]{0,63}$/);
const field = z.string().regex(/^[a-zA-Z][a-zA-Z0-9_]{0,39}$/).refine(name => !Object.hasOwn(Object.prototype, name));
const route = z.string().max(480).refine(raw => {
  const url = URL.parse(raw);
  return !!url && ["https:", "http:"].includes(url.protocol) && raw === url.origin + url.pathname;
});
const network = z.strictObject({
  pages: z.record(field, route).optional(),
  reads: z.array(route).max(50).optional(),
  graphql: z.array(route).max(10).optional(),
  write: z.strictObject({
    method: z.enum(["POST", "PUT", "PATCH"]), endpoint: route, label: z.string().trim().min(1).max(100),
    attachment: z.strictObject({ selector, field }).optional(),
  }).optional(),
});
const declaration = z.strictObject({
  url: route,
  network: network.optional(),
  account: selector,
  query: selector,
  fields: z.record(field, selector).optional(),
  submit: selector.optional(),
  success: selector.optional(),
}).refine(web => {
  const ids = [web.account, web.query];
  const write = web.network?.write;
  if (web.network && !!write !== !!web.submit) return false;
  if (write?.attachment) {
    if (Object.hasOwn(web.fields ?? {}, write.attachment.field)) return false;
    ids.push(write.attachment.selector);
  }
  if (web.fields || web.submit || web.success) {
    if (!web.fields || !web.submit || !web.success) return false;
    const fields = Object.values(web.fields);
    if (!fields.length || fields.length > 10) return false;
    ids.push(...fields, web.submit, web.success);
  }
  return new Set(ids).size === ids.length;
});
export const signedWebDeclaration = declaration;
export const webDeclaration = declaration.refine(web => web.url.startsWith("https://"));
export type WebDeclaration = z.infer<typeof webDeclaration>;
export const webInput = z.union([
  z.strictObject({ action: z.enum(["status", "query"]), page: field.optional() }),
  z.strictObject({ action: z.enum(["fill", "submit"]), values: z.record(field, z.string().max(2000)), page: field.optional(), attachment: z.string().max(1024).optional() }),
]);
export type WebInput = z.infer<typeof webInput>;
export type WebAction = "status" | "query" | "fill" | "submit";
export interface WebGrant {
  url: string;
  account: string;
  write: boolean;
  /** Exact permitted actions when provided; falls back to legacy write boolean when omitted. */
  actions?: readonly WebAction[];
}
export interface WebContext {
  writeDir?: string;
  reviewReceipt?(details: { url: string; account: string; at: string; reference: string }): Promise<boolean>;
  enhancedWeb?: () => boolean;
  browser: Pick<BrowserService, "agentRpc">;
  target: BrowserTarget;
  origins?: { business: string[]; asset?: string[]; sso?: string[] };
  fileRoots?: readonly string[];
  grant(): WebGrant | undefined;
  approve(summary: { url: string; account: string; values: Record<string, string>; button: string;
    endpoint?: string; attachment?: { name: string; bytes: number; sha256: string } }): Promise<boolean>;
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
  const { data: web } = parsed;
  const operation = request.data;
  const rules = web.network;
  const file = "attachment" in operation ? operation.attachment : undefined;
  if (!rules) {
    if (operation.page || file) return { status: "denied" };
    return execute(context, web, operation);
  }
  const url = operation.page ? rules.pages?.[operation.page] : web.url;
  const enabled = context.enhancedWeb ?? (() => process.env.AI_BOT_OPEN_WEB === "1");
  if (!enabled() || !url || !context.origins?.business.includes(new URL(url).origin)
      || !context.grant()?.actions?.includes(operation.action) || !context.grant()?.account) return { status: "denied" };
  const write = operation.action === "submit" ? rules.write : undefined;
  if (!!file !== !!write?.attachment) return { status: "denied" };
  let staged: StagedWebAttachment | undefined;
  try {
    if (file) staged = stageWebAttachment(file, context.fileRoots ?? []);
    const access: WebAccess = {
      ...context.origins, reads: [url, ...(rules.reads ?? [])], graphql: rules.graphql,
      valid: () => enabled() && !!context.grant()?.actions?.includes(operation.action),
    };
    return await withWebAccess(context.target.key, access, write && new URL(write.endpoint).origin, async attached => {
      const result = await execute(context, { ...web, url }, operation, access, attached, staged);
      return access.blocked && !access.write?.used && result.status !== "denied" ? { status: "takeover" as const } : result;
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AppInvalidated") throw error;
    return { status: "takeover" };
  } finally { staged?.dispose(); }
}

async function execute(context: WebContext, web: WebDeclaration, operation: WebInput,
  access?: WebAccess, attached?: () => boolean, staged?: StagedWebAttachment): Promise<WebResult> {
  const grantUrl = access ? context.grant()?.url : web.url;
  const values = "values" in operation ? operation.values : undefined;
  if (values && (!web.fields || Object.keys(web.fields).length !== Object.keys(values).length
    || Object.keys(web.fields).some(key => !Object.hasOwn(values, key)) || JSON.stringify(values).length > 16000)) return { status: "denied" };
  const grant = context.grant();
  const account = grant?.account;
  const actionAllowed = (current: WebGrant | undefined): boolean => {
    if (!current) return false;
    if (current.actions) return current.actions.includes(operation.action);
    return !values || current.write === true;
  };
  const allowed = () => {
    const current = context.grant();
    return !!account?.trim() && account.length <= 256 && current && current.url === grantUrl && current.account === account
      && actionAllowed(current);
  };
  if (!account || grant.url !== grantUrl || !allowed()) return { status: "denied" };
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
    if (attached && !attached() && !view.tab && !view.heldByPerson) {
      await call("agent_browser_open", { tab: "new" });
      view = await status();
    }
    if (attached && !attached()) return { status: "takeover" };
    if (!view.heldByPerson && view.url !== web.url && !values) {
      await call("agent_browser_open", { tab: "new", url: web.url });
      view = await status();
    }
    if (view.heldByPerson || view.url !== web.url || !view.tab) return { status: "takeover" };
    const tab = view.tab;
    const nonce = randomUUID();
    const step = async (action: WebInput["action"] | "review" | "recheck") => result.parse(JSON.parse(await call("agent_browser_eval", {
      tab, world: "isolated", expression: webStep({ web, account, action, values, nonce }),
    })));
    const endpoint = web.network?.write?.endpoint ?? web.url;
    const scope = "web:" + createHash("sha256").update(JSON.stringify([endpoint, account])).digest("hex");
    if (operation.action !== "submit") {
      const result = await step(operation.action);
      if (result.status === "read" && operation.action === "query" && context.writeDir && context.reviewReceipt && !sending.has(scope)) {
        const pending = pendingWebReview(context.writeDir, scope);
        if (pending && await context.reviewReceipt({ url:web.url, account, at:pending.at, reference:pending.reference })) {
          guard();
          pending.confirm();
        }
      }
      return result;
    }
    const review = await step("review");
    if (review.status !== "ready" || !review.text) return { status: review.status === "unknown" ? "unknown" : "takeover" };
    const write = web.network?.write;
    if (await context.approve({ url: web.url, account, values: { ...operation.values }, button: write?.label ?? review.text,
      ...(write && { endpoint: write.endpoint }), ...(staged && { attachment: staged.info }) }) !== true)
      return { status: "cancelled" };
    guard();
    const current = await status();
    if (current.heldByPerson || current.tab !== tab || current.url !== web.url) return { status: "takeover" };
    if (access && write) {
      const values = { ...operation.values };
      if (staged && write.attachment) {
        const rechecked = await step("recheck");
        if (rechecked.status !== "ready" || rechecked.text !== review.text || !staged.matches()) return { status: "takeover" };
        await call("agent_browser_upload", { tab, selector: write.attachment.selector, files: [staged.path] });
        values[write.attachment.field] = staged.encoded;
      }
      if (access.blocked) return { status: "takeover" };
      access.write = { endpoint: write.endpoint, method: write.method, values, used: false };
    }
    const key = ["web", write?.endpoint ?? web.url, account, Object.entries(operation.values).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0), staged?.info.sha256];
    if (context.writeDir && (sending.has(scope) || !reserveWrite(context.writeDir, key, scope))) {
      if (access) delete access.write;
      return { status: "unknown" };
    }
    if (context.writeDir) sending.add(scope);
    try {
      dispatched = true;
      const receipt = await step("submit");
      if (access && !access.write?.used) return { status: "takeover" };
      if (receipt.status === "confirmed" && context.writeDir) acknowledgeWrite(context.writeDir, key, scope);
      return receipt;
    } finally { if (context.writeDir) sending.delete(scope); }
  } catch (error) {
    if (error instanceof Error && error.name === "AppInvalidated") throw error;
    return { status: dispatched ? "unknown" : allowed() ? "takeover" : "denied" };
  }
}
