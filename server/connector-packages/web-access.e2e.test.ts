import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { expect, it, vi } from "vitest";
import { FixtureServer } from "../browser/cdp/testing/fixtures.ts";
import { CHROME } from "../browser/cdp/testing/real-chrome.ts";
import { startService } from "../browser/testing/real-service.ts";
import { runWeb, type WebInput } from "./web.ts";
import { browserEngineConfigSchema, enhancedWebEnabled } from "../browser/config.ts";

it("respects the selected browser and the saved web preference independently of the old opt-in", () => {
  const enabled = (value: object, policy?: string) =>
    enhancedWebEnabled({ browserEngine: browserEngineConfigSchema.parse(value) }, policy);
  vi.stubEnv("AI_BOT_OPEN_WEB", undefined);
  try {
    expect(enabled({})).toBe(false);
    expect(enabled({ engine: "agent-browser", enhancedWeb: true }, "1")).toBe(false);
    expect(enabled({ engine: "chrome" })).toBe(true);
    expect(enabled({ engine: "chrome", enhancedWeb: false }, "1")).toBe(false);
    expect(enabled({ engine: "chrome", enhancedWeb: true }, "0")).toBe(false);
  } finally { vi.unstubAllEnvs(); }
});

it.skipIf(!CHROME)("applies the signed web policy to actual navigation, a dynamic form, a host-selected attachment and the reviewed submission", async context => {
  const site = await FixtureServer.start();
  context.onTestFinished(() => { vi.unstubAllEnvs(); return site.close(); });
  const real = await startService();
  context.onTestFinished(() => real.close());
  const writes: string[] = [];
  const endpoint = site.route("/book", r => { writes.push(r.method!); return { body: "sent" }; });
  const attachment = join(real.dataDir, "invoice.txt");
  writeFileSync(attachment, "invoice");
  const html = `<p id="user">Ada</p><p id="list">Your trips</p>
    <form><select id="city"><option>Beijing</option><option>Paris</option></select>
    <input id="file" type="file"><button type="button" id="go">Book</button></form>
    <p id="receipt"></p>
    <script>
      document.querySelector("#go").onclick = async () => {
        const invoice = btoa(await document.querySelector("#file").files[0].text());
        const city = document.querySelector("#city").value;
        const response = await fetch("/book", {method:"POST", headers:{"content-type":"application/json"}, body:JSON.stringify({city,invoice})});
        document.querySelector("#receipt").innerText = await response.text();
      };
    </script>`;
  const url = site.page("/home", html);
  const detail = site.page("/detail", html);
  const config = { url, account: "#user", query: "#list", fields: { city: "#city" }, submit: "#go", success: "#receipt",
    network: { pages: { detail }, write: { endpoint, label: "Book a trip", method: "POST" as const, attachment: { selector: "#file", field: "invoice" } } } };
  const target = { session: "test", key: "bot:one:trip:account" };
  const approve = vi.fn(async () => true);
  const run = (input: WebInput, enhancedWeb?: () => boolean) => runWeb({ target, browser: real.service, approve, enhancedWeb, origins: { business: [new URL(url).origin] },
    fileRoots: [real.dataDir], grant: () => ({ url, account: "Ada", write: true, actions: ["query", "fill", "submit"] }) }, config, input);
  vi.stubEnv("AI_BOT_OPEN_WEB", undefined);
  expect(await run({ action: "query" })).toEqual({ status: "denied" });
  expect(await run({ action: "query" }, () => enhancedWebEnabled({ browserEngine: { engine: "chrome" } }))).toEqual({ status: "read", text: "Your trips" });
  vi.stubEnv("AI_BOT_OPEN_WEB", "1");
  expect(await run({ action: "query" }, () => false)).toEqual({ status: "denied" });
  expect(await run({ action: "query" })).toEqual({ status: "read", text: "Your trips" });
  expect(await run({ action: "query", page: "detail" })).toEqual({ status: "read", text: "Your trips" });
  const values = { city: "Paris" };
  expect(await run({ action: "fill", values, page: "detail" })).toEqual({ status: "filled" });
  for (const change of [
    "document.querySelector('#file').replaceWith(document.querySelector('#file').cloneNode())",
    "(() => {const f=document.querySelector('form'), next=f.cloneNode();next.append(...f.childNodes);f.replaceWith(next)})()",
    "document.querySelector('#user').textContent='Bob'",
  ]) {
    approve.mockImplementationOnce(async () => {
      await real.peek(target, change);
      return true;
    });
    expect(await run({ action: "submit", values, page: "detail", attachment })).toEqual({ status: "takeover" });
    expect(await real.peek(target, "document.querySelector('#file').files.length")).toBe(0);
    await real.peek(target, "document.querySelector('#user').textContent='Ada'");
    expect(await run({ action: "fill", values, page: "detail" })).toEqual({ status: "filled" });
  }
  expect(writes).toEqual([]);
  expect(await run({ action: "submit", values, page: "detail", attachment })).toEqual({ status: "confirmed", text: "sent" });
  expect(approve).toHaveBeenCalledWith(expect.objectContaining({ endpoint, attachment: expect.objectContaining({ name: "invoice.txt", bytes: 7 }) }));
  expect(writes).toEqual(["POST"]);
}, 60000);
