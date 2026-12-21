import { expect, it, vi } from "vitest";
import { runWeb, webDeclaration, webInput, type WebContext } from "./web.ts";

const url = "https://orders.example.com/orders";
const read = { url, account: "#account", query: "#orders" };
const config = { ...read, fields: { title: "#title" }, submit: "#create", success: "#receipt" };
const grant = { url, account: "Ada", write: true };
const input = { action: "submit", values: { title: "Report" } } as const;
const response = (data: unknown) => ({ content: [{ type: "text", text: JSON.stringify(data) }] });
const page = { tab: "t1", url, heldByPerson: false };

function fixture() {
  const agentRpc = vi.fn<WebContext["browser"]["agentRpc"]>();
  const approve = vi.fn(async () => true);
  const access = vi.fn<WebContext["grant"]>(() => grant);
  const context = { browser: { agentRpc }, target: { session: "fixture", key: "temp:fixture" }, approve, grant: access };
  return { context, agentRpc, approve, access };
}

it("accepts only fixed HTTPS pages, unique IDs and complete web declarations", () => {
  expect(webDeclaration.parse(read)).toEqual(read);
  expect(webDeclaration.parse(config)).toEqual(config);
  for (const change of [
    { url: "http://127.0.0.1:3000/test" }, { url: "javascript:void(0)" }, { url: url + "?token=secret" },
    { url: "https://abc:password@example.com/" }, { url: url + "#other" }, { script: "1" }, { account: "#title" },
    { fields: { constructor: "#field" } }, { success: undefined }, { submit: "button, #other" }, { query: "body" },
  ]) expect(webDeclaration.safeParse({ ...config, ...change }).success).toBe(false);
  for (const arg of [{ ...input, approved: true }, { ...input, account: "Bob" }, { action: "query", selector: "body" },
    { action: "eval", script: "1" }]) expect(webInput.safeParse(arg).success).toBe(false);
});

it("never starts a browser without matching account authorization, page, permissions and inputs", async () => {
  const { context, access, agentRpc, approve } = fixture();
  for (const permission of [undefined, { ...grant, account: "" }, { ...grant, url: url + "/other" }, { ...grant, write: false }]) {
    access.mockReturnValue(permission);
    expect(await runWeb(context, config, input)).toEqual({ status: "denied" });
  }
  access.mockReturnValue(grant);
  expect(await runWeb(context, read, input)).toEqual({ status: "denied" });
  expect(await runWeb(context, config, { ...input, values: { other: "Report" } })).toEqual({ status: "denied" });
  expect(agentRpc).not.toHaveBeenCalled();
  expect(approve).not.toHaveBeenCalled();
});

it("yields to the person and rechecks the grant after approval", async () => {
  const { context, agentRpc, approve, access } = fixture();
  agentRpc.mockResolvedValueOnce(response({ ...page, heldByPerson: true }))
    .mockResolvedValueOnce(response(page)).mockResolvedValueOnce(response({ status: "ready", text: "Create" }));
  expect(await runWeb(context, config, input)).toEqual({ status: "takeover" });
  expect(approve).not.toHaveBeenCalled();
  approve.mockImplementationOnce(async () => {
    access.mockReturnValue(undefined);
    return true;
  });
  expect(await runWeb(context, config, input)).toEqual({ status: "denied" });
  expect(agentRpc).toHaveBeenCalledTimes(3);
});

it("never retries or exposes raw browser errors when the submit response is lost", async () => {
  const { context, agentRpc, approve } = fixture();
  agentRpc.mockResolvedValueOnce(response(page)).mockResolvedValueOnce(response({ status: "ready", text: "Create" }))
    .mockResolvedValueOnce(response(page)).mockRejectedValueOnce(new Error("private page content"));
  expect(await runWeb(context, config, input)).toEqual({ status: "unknown" });
  expect(agentRpc).toHaveBeenCalledTimes(4);
  expect(approve).toHaveBeenCalledOnce();
});
