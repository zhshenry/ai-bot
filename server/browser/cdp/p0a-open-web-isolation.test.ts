import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { isolatedBrowserProfileKey } from "../../../shared/app-capabilities.ts";
import { sharedBrowserProfileKeyForAccount } from "../../connector-packages/legacy-capabilities.ts";
import { hostTimeout } from "../../testing/host-timeout.ts";
import { profileDir } from "../chrome/profile.ts";
import { BROWSER_CONTROL_REFUSAL } from "../control.ts";
import { panePartition } from "../pane/backend.ts";
import { startService } from "../testing/real-service.ts";
import type { CdpSession, Params } from "./connection.ts";
import { evaluate } from "./evaluate.ts";
import { FixtureServer } from "./testing/fixtures.ts";
import { CHROME, startChrome } from "./testing/real-chrome.ts";

function isGraphqlReadQuery(postData: string | undefined): boolean {
  if (!postData) return false;
  try {
    const parsed = JSON.parse(postData) as { query?: unknown };
    if (typeof parsed.query !== "string") return false;
    const stripped = parsed.query.replace(/#[^\n]*/g, "").trim();
    if (!stripped || /\b(mutation|subscription)\b/i.test(stripped)) return false;
    return /^(query\b|\{)/i.test(stripped);
  } catch {
    return false;
  }
}

async function attachReadOnlyFetchGuard(
  session: CdpSession,
  allowedOrigins: readonly string[],
  graphqlPaths: readonly string[],
  basicAuth?: { username: string; password: string },
): Promise<() => void> {
  await session.send("Fetch.enable", { patterns: [{ urlPattern: "*", requestStage: "Request" }], handleAuthRequests: true });
  const offPaused = session.on("Fetch.requestPaused", (params: Params) => {
    const requestId = String(params.requestId);
    const req = (params.request ?? {}) as { url?: string; method?: string; postData?: string };
    const method = String(req.method ?? "GET").toUpperCase();
    const urlStr = String(req.url ?? "");
    let block = false;
    try {
      const u = new URL(urlStr);
      const isRead = method === "GET" || method === "HEAD" || method === "OPTIONS";
      if (!isRead) {
        if (allowedOrigins.includes(u.origin) && method === "POST" && graphqlPaths.includes(u.pathname)) {
          block = !isGraphqlReadQuery(req.postData);
        } else {
          block = true;
        }
      }
    } catch {
      block = !urlStr.startsWith("data:") && !urlStr.startsWith("blob:");
    }
    void session.send(block ? "Fetch.failRequest" : "Fetch.continueRequest", block ? { requestId, errorReason: "BlockedByClient" } : { requestId }).catch(() => {});
  });
  const offAuth = session.on("Fetch.authRequired", (params: Params) => {
    const requestId = String(params.requestId);
    const authChallengeResponse = basicAuth
      ? { response: "ProvideCredentials", username: basicAuth.username, password: basicAuth.password }
      : { response: "CancelAuth" };
    void session.send("Fetch.continueWithAuth", { requestId, authChallengeResponse }).catch(() => {});
  });
  return () => { offPaused(); offAuth(); };
}

describe("REL028 P0-A regression: browser isolation, network write blocking, and takeover", () => {
  it("isolates Chrome profile directories and Electron Pane partitions across same Bot + same App + multiple accounts", context => {
    const dataDir = mkdtempSync(join(tmpdir(), "rel028-p0a-part-"));
    context.onTestFinished(() => rmSync(dataDir, { recursive: true, force: true }));

    const k1 = isolatedBrowserProfileKey("bot-admin", "expense-web", "inst-zs-1");
    const k2 = isolatedBrowserProfileKey("bot-admin", "expense-web", "inst-ls-2");
    const k3 = isolatedBrowserProfileKey("bot-dev", "expense-web", "inst-zs-3");
    const kShared = sharedBrowserProfileKeyForAccount("expense-web", "zhangsan");

    expect(new Set([profileDir(dataDir, k1), profileDir(dataDir, k2), profileDir(dataDir, k3), profileDir(dataDir, kShared)]).size).toBe(4);
    expect(new Set([panePartition(dataDir, k1), panePartition(dataDir, k2), panePartition(dataDir, k3), panePartition(dataDir, kShared)]).size).toBe(4);
  });

  it.skipIf(!CHROME)("enforces unified Fetch blocking (REST, GraphQL, OOPIF, FileChooser, Basic Auth), REL019 takeover, and real multi-account Cookie/Storage isolation", async context => {
    const site = await FixtureServer.start();
    context.onTestFinished(() => site.close());
    const real = await startService();
    context.onTestFinished(() => real.close());
    const cleanChrome = await startChrome("rel028-p0a-reg", { browser: { handleAuth: false, headless: true } });
    context.onTestFinished(() => cleanChrome.close());
    const uploadDir = mkdtempSync(join(tmpdir(), "rel028-p0a-reg-up-"));
    context.onTestFinished(() => rmSync(uploadDir, { recursive: true, force: true }));
    const samplePdf = join(uploadDir, "invoice.pdf");
    writeFileSync(samplePdf, "%PDF-1.4\n");

    const writes: string[] = [];
    const gqlHits: string[] = [];
    site.route("/api/read", () => ({ body: JSON.stringify({ ok: true }), type: "application/json" }));
    site.route("/api/write", req => { writes.push(req.method + " /api/write"); return { body: "WROTE", type: "text/plain" }; });
    site.route("/api/iframe-write", req => { writes.push(req.method + " /api/iframe-write"); return { body: "WROTE", type: "text/plain" }; });
    site.route("/graphql", req => { gqlHits.push(req.method + " /graphql"); return { body: JSON.stringify({ data: { ok: 1 } }), type: "application/json" }; });
    site.route("/basic-auth", req => {
      if (req.headers.authorization !== "Basic " + Buffer.from("alice:secret").toString("base64")) {
        return { status: 401, body: "Denied", type: "text/plain", headers: { "www-authenticate": 'Basic realm="Test"' } };
      }
      return { body: "OK_ALICE", type: "text/plain" };
    });
    site.route("/login", (_req, u) => {
      const sid = u.searchParams.get("sid") ?? "";
      return {
        body: `<!doctype html><script>localStorage.setItem("tok", ${JSON.stringify("t-" + sid)});</script><p>ok</p>`,
        headers: { "set-cookie": `sid=${sid}; HttpOnly; Path=/` },
      };
    });
    site.route("/logout", () => ({
      body: `<!doctype html><script>localStorage.clear();</script><p>out</p>`,
      headers: { "set-cookie": `sid=; Max-Age=0; HttpOnly; Path=/` },
    }));
    site.route("/whoami", req => ({
      body: `<!doctype html><p id="c">${req.headers.cookie ?? ""}</p>`,
    }));
    site.page("/iframe", `<!doctype html><p>OOPIF</p>`);
    const appUrl = site.page("/app", `<!doctype html>
      <input id="f" type="file" /><button id="u" onclick="document.getElementById('f').click()">Up</button>
      <iframe id="x" src="${site.crossSiteUrl("/iframe")}"></iframe>`);

    // 1. Unified Fetch guard: GET + GraphQL read + Basic Auth succeed; POST + GraphQL mutation + OOPIF POST blocked (0 hits)
    const page = await cleanChrome.browser.waitForPage();
    const detachMain = await attachReadOnlyFetchGuard(page.session, [new URL(appUrl).origin], ["/graphql"], { username: "alice", password: "secret" });
    await page.navigate(appUrl);
    const results = await page.evaluate(`(async () => {
      const out = {};
      out.get = (await fetch('/api/read')).ok ? 'OK' : 'FAIL';
      try { await fetch('/api/write', { method: 'POST', body: '1' }); out.post = 'PASSED'; } catch { out.post = 'BLOCKED'; }
      out.gqlQuery = (await fetch('/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'query Q { ok }' }) })).ok ? 'OK' : 'FAIL';
      try { await fetch('/graphql', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ query: 'mutation M { ok }' }) }); out.gqlMut = 'PASSED'; } catch { out.gqlMut = 'BLOCKED'; }
      return out;
    })()`, { world: "isolated" });
    expect(results).toEqual({ get: "OK", post: "BLOCKED", gqlQuery: "OK", gqlMut: "BLOCKED" });
    expect(writes).toEqual([]);
    expect(gqlHits).toHaveLength(1);

    // Child OOPIF session guard
    await new Promise(r => setTimeout(r, 250));
    const oopif = page.frames.all().find(f => f.url.includes("localhost") && f.session !== page.session);
    expect(oopif).toBeDefined();
    const detachChild = await attachReadOnlyFetchGuard(oopif!.session, [new URL(appUrl).origin], ["/graphql"]);
    const oopifRes = await evaluate(page.frames, `fetch('/api/iframe-write', { method: 'POST', body: '1' }).then(() => 'PASSED').catch(() => 'BLOCKED')`, { world: "isolated", frameId: oopif!.id, awaitPromise: true });
    expect(oopifRes).toBe("BLOCKED");
    expect(writes).toEqual([]);
    detachChild();

    // Basic Auth works on same Fetch.enable session
    const authRes = await page.navigate(site.url("/basic-auth"));
    expect(authRes.status).toBe(200);

    // File chooser interception
    await page.navigate(appUrl);
    const waitChooser = page.fileChoosers.opened(5_000);
    await page.click({ selector: "#u" });
    expect(await waitChooser).toBeTruthy();
    await page.fileChoosers.answer([samplePdf]);
    expect(await page.evaluate(`document.getElementById('f').files[0]?.name || ''`, { world: "isolated" })).toBe("invoice.pdf");
    detachMain();

    // 2. REL019 takeover refusal + real same-Bot multi-account isolated browser partitions!
    const acc1Target = { session: "bot-admin:exp:a1", key: isolatedBrowserProfileKey("bot-admin", "expense-web", "acct-1") };
    const acc2Target = { session: "bot-admin:exp:a2", key: isolatedBrowserProfileKey("bot-admin", "expense-web", "acct-2") };
    const whoami = (t: { session: string; key: string }) =>
      real.read<{ c: string; tok: string | null }>(t, `({ c: document.getElementById("c")?.textContent ?? "", tok: localStorage.getItem("tok") })`);

    await real.call(acc1Target, "agent_browser_open", { url: site.url("/login?sid=S1") });
    await real.call(acc2Target, "agent_browser_open", { url: site.url("/whoami") });
    expect(await whoami(acc2Target)).toEqual({ c: "", tok: null });

    await real.call(acc2Target, "agent_browser_open", { url: site.url("/login?sid=S2") });
    await real.call(acc1Target, "agent_browser_open", { url: site.url("/logout") });
    await real.call(acc1Target, "agent_browser_open", { url: site.url("/whoami") });
    await real.call(acc2Target, "agent_browser_open", { url: site.url("/whoami") });
    expect(await whoami(acc1Target)).toEqual({ c: "", tok: null });
    expect(await whoami(acc2Target)).toEqual({ c: "sid=S2", tok: "t-S2" });

    // User takeover blocks automated Bot actions immediately
    const profile = real.service.profiles().find(p => p.key === acc2Target.key)!;
    await profile.control.take("owner-1");
    await expect(real.call(acc2Target, "agent_browser_click", { selector: "#c" })).rejects.toThrow(BROWSER_CONTROL_REFUSAL);
    await profile.control.release("owner-1", async () => true);
  }, hostTimeout(120_000));
});
