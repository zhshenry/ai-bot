import { expect, it, vi } from "vitest";
import { FixtureServer } from "../browser/cdp/testing/fixtures.ts";
import { CHROME } from "../browser/cdp/testing/real-chrome.ts";
import { startService } from "../browser/testing/real-service.ts";
import { hostTimeout } from "../testing/host-timeout.ts";
import { runWeb, type WebInput } from "./web.ts";

it.skipIf(!CHROME)("binds a real Chrome form to its site, account, reviewed controls and receipt without replay", async context => {
  const site = await FixtureServer.start();
  context.onTestFinished(() => site.close());
  const real = await startService();
  context.onTestFinished(() => real.close());
  const writes: string[] = [];
  site.route("/create", (req, url) => {
    writes.push(req.method + " " + url.searchParams.get("subject"));
    return { body: "Created #42", type: "text/plain" };
  });
  const url = site.page("/orders", `<!doctype html>
    <p id="account">Sign in</p><p id="list">Order #41</p>
    <form><input id="title"><button type="button" id="send">Create</button></form>
    <p id="receipt"></p>
    <script>
      document.querySelector("#send").onclick = async () => {
        const value = document.querySelector("#title").value;
        const result = await fetch("/create?subject=" + encodeURIComponent(value), {method:"POST"});
        if(value !== "lost") document.querySelector("#receipt").textContent = await result.text();
      }
    </script>`);
  const target = { session: "web-fixture", key: "temp:web-fixture" };
  const web = { url, account: "#account", query: "#list", fields: { title: "#title" }, submit: "#send", success: "#receipt" };
  const approve = vi.fn(async () => true);
  const grant = { url, account: "Ada", write: true };
  const run = (input: WebInput) => runWeb({ browser: real.service, target, grant: () => grant, approve }, web, input);
  const change = async (expression: string) => {
    const r = await real.call(target, "agent_browser_eval", { expression });
    expect(r.isError, real.text(r)).toBeUndefined();
  };
  const signIn = () => change('document.getElementById("account").textContent = "Ada"');
  expect(await run({ action: "status" })).toEqual({ status: "takeover" });
  await signIn();
  expect(await run({ action: "status" })).toEqual({ status: "ready" });
  expect(await run({ action: "query" })).toEqual({ status: "read", text: "Order #41" });
  const values = { title: 'report"); document.body.remove(); //' };
  const submit = () => run({ action: "submit", values });
  await change('document.getElementById("title").type = "password"');
  expect(await run({ action: "fill", values })).toEqual({ status: "takeover" });
  await change('document.getElementById("title").type = "text"');
  expect(await run({ action: "fill", values })).toEqual({ status: "filled" });
  await change('document.getElementById("receipt").textContent = "Created #41"');
  expect(await submit()).toEqual({ status: "takeover" });
  expect(approve).not.toHaveBeenCalled();
  await change('document.getElementById("receipt").textContent = ""');
  approve.mockResolvedValueOnce(false);
  expect(await submit()).toEqual({ status: "cancelled" });
  expect(approve).toHaveBeenCalledWith({ url, account: "Ada", button: "Create", values });
  approve.mockImplementationOnce(async () => {
    await change('document.getElementById("account").textContent = "Bob"');
    return true;
  });
  expect(await submit()).toEqual({ status: "takeover" });
  expect(await run({ action: "query" })).toEqual({ status: "takeover" });
  await signIn();
  approve.mockImplementationOnce(async () => {
    await change('document.getElementById("title").value = "changed"');
    return true;
  });
  expect(await submit()).toEqual({ status: "takeover" });
  expect(writes).toEqual([]);
  expect(await run({ action: "fill", values })).toEqual({ status: "filled" });
  approve.mockImplementationOnce(async () => {
    await change('document.querySelector("form").appendChild(document.createElement("input"))');
    return true;
  });
  expect(await submit()).toEqual({ status: "takeover" });
  expect(writes).toEqual([]);
  await change('document.querySelector("form > input:last-child").remove()');
  expect(await submit()).toEqual({ status: "confirmed", text: "Created #42" });
  expect(writes).toEqual(["POST " + values.title]);
  await real.call(target, "agent_browser_open", { url });
  await signIn();
  values.title = "lost";
  expect(await run({ action: "fill", values })).toEqual({ status: "filled" });
  expect(await submit()).toEqual({ status: "unknown" });
  approve.mockClear();
  expect(await submit()).toEqual({ status: "unknown" });
  expect(approve).not.toHaveBeenCalled();
  expect(writes).toHaveLength(2);
  expect(writes[1]).toBe("POST lost");
  const other = site.crossSiteUrl("/orders");
  await real.call(target, "agent_browser_open", { url: other });
  await signIn();
  expect(await run({ action: "fill", values })).toEqual({ status: "takeover" });
}, hostTimeout(120_000));
