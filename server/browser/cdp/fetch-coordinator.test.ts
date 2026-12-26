import { expect, it, vi } from "vitest";
import { graphqlRead } from "./graphql-read.ts";
import { profileFetchPolicy, withWebAccess, type WebAccess } from "./fetch-coordinator.ts";
import { evaluate } from "./evaluate.ts";
import { CHROME, startChrome } from "./testing/real-chrome.ts";
import { FixtureServer } from "./testing/fixtures.ts";

it("parses only a single read operation and rejects opaque or mixed documents", () => {
  for (const query of ["query Work($id: ID!) { person(id: $id) { name } }", "{ search(text: \"mutation\") }", "# hello\n{ names }"])
    expect(graphqlRead(JSON.stringify({ query })), query).toBe(true);
  for (const query of ["mutation M { edit }", "subscription { data }", "{ x } mutation { y }", "query { x", "{ }", "query { ...A }", "{ x } { y }", "query\n nonsense"])
    expect(graphqlRead(JSON.stringify({ query })), query).toBe(false);
  expect(graphqlRead('[{"query":"{x}"}]')).toBe(false);
  expect(graphqlRead('{"query":"{x}","extensions":{"id":"1"}}')).toBe(false);
});

it("limits egress by purpose, approved request values and one-shot origin lock", async () => {
  const site = "https://business.example";
  const endpoint = site + "/submit";
  const access: WebAccess = { business: [site], sso: ["https://login.example"], asset: ["https://cdn.example"],
    reads: [site + "/"], valid: () => true, write: { endpoint, method: "POST", values: { a: "b" }, used: false } };
  await withWebAccess("test", access, site, async () => {
    await expect(withWebAccess("other", access, site, async () => false)).rejects.toThrow();
    const guard = profileFetchPolicy("test")!;
    const get = (url: string, type: string) => guard({ url, method: "GET" }, type, false, "top");
    expect(get(site + "/", "Document")).toBe(true);
    expect(get("https://login.example/", "Document")).toBe(true);
    expect(get("https://cdn.example/logo", "Image")).toBe(true);
    expect(get("https://cdn.example/", "Document")).toBe(false);
    expect(get(site + "/delete", "Fetch")).toBe(false);
    const request = { url: endpoint, method: "POST", headers: { "Content-Type": "application/json" }, postData: '{"a":"b"}' };
    expect(guard(request, "Fetch", true, "top")).toBe(false);
    expect(guard({ ...request, postData: '{"a":"other"}' }, "Fetch", false, "top")).toBe(false);
    expect(guard(request, "Fetch", false, "top")).toBe(true);
    expect(guard(request, "Fetch", false, "top")).toBe(false);
  });
});

it("does not reuse the protection status of a closed or replaced browser", async () => {
  const origin = "https://business.example";
  const access = { business: [origin], reads: [origin + "/"], valid: () => true };
  await withWebAccess("test-close", access, undefined, async attached => {
    const previous = profileFetchPolicy("test-close")!;
    expect(attached()).toBe(true);
    const next = profileFetchPolicy("test-close")!;
    previous.detach!();
    expect(previous({ method: "GET", url: origin }, "Document", false, "top")).toBe(false);
    expect(attached()).toBe(true);
    next.detach!();
    expect(attached()).toBe(false);
  });
});

it.skipIf(!CHROME)("guards a real browser with Basic Auth, query POSTs and cross-site child frames", async context => {
  const site = await FixtureServer.start();
  context.onTestFinished(() => site.close());
  const writes: string[] = [];
  const gql: string[] = [];
  site.route("/write", r => { writes.push(r.method!); return { body: "wrote" }; });
  site.route("/graphql", r => { gql.push(r.method!); return { body: "{}" }; });
  site.route("/auth", r => r.headers.authorization === "Basic " + Buffer.from("user:pass").toString("base64")
    ? { body: "accepted" } : { status: 401, headers: { "www-authenticate": 'Basic realm="Fixture"' }, body: "reject" });
  site.page("/frame", '<p>child</p><script>fetch("/write",{method:"POST",body:"child"}).catch(()=>{})</script>');
  const cross = site.crossSiteUrl("/frame");
  const url = site.page("/test", '<iframe src="' + cross + '"></iframe>');
  const key = "bot:a:orders:test";
  await withWebAccess(key, { business: [new URL(url).origin, new URL(cross).origin],
    reads: [url, cross, site.url("/auth")], graphql: [site.url("/graphql")], valid: () => true }, undefined, async () => {
    const real = await startChrome("web-network", { takeFirstNavigation: false,
      browser: { handleAuth: true, fetchPolicy: profileFetchPolicy(key) } });
    context.onTestFinished(() => real.close());
    const p = await real.browser.waitForPage();
    p.auth.onChange(q => { if (q) void p.auth.answer({ username: "user", password: "pass" }); });
    expect((await p.navigate(site.url("/auth"))).status).toBe(401);
    await vi.waitFor(async () => expect(await p.evaluate("document.body.innerText", { world: "isolated" })).toBe("accepted"), { timeout: 5000 });
    await p.navigate(url);
    const result = await p.evaluate(`(async () => {
      const send = (url, method, body) => fetch(url, { method, headers: {"content-type":"application/json"}, body })
        .then(r => r.ok, () => false);
      const graphql = query => send("/graphql","POST",JSON.stringify({query}));
      navigator.sendBeacon("/write","X");
      return [await send("/write","POST","{}"), await send("/write","PUT","{}"),
        await graphql("{ records }"), await graphql("mutation { send }")];
    })()`, { world: "isolated" });
    expect(result).toEqual([false, false, true, false]);
    const child = p.frames.all().find(f => f.url === cross && f.session !== p.session);
    expect(child).toBeDefined();
    expect(await evaluate(p.frames, "fetch('/write',{method:'DELETE'}).then(()=>true,()=>false)",
      { world: "isolated", frameId: child!.id, awaitPromise: true })).toBe(false);
    expect(writes).toEqual([]);
    expect(gql).toEqual(["POST"]);
  });
}, 60000);
